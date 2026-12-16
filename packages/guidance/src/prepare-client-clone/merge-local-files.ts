/**
 * Pure merges of the clone's local files. Each takes a file's current text and what the skill owned after its last
 * run, and returns the new text and what the skill owns now, so that a rerun replaces only the skill's own entries
 * and keeps the developer's.
 */
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';

import { isRecord } from '../lib/type-guards.ts';

/** The collection that delivers the engagement-conduct rulebook. */
export const CONDUCT_COLLECTION = 'client-engagement';

/** The entries that the skill wrote into the clone, recorded so that a rerun can replace them. */
export interface OwnedState {
  version: 1;
  kb?: { name: string; path: string };
  denyRules: string[];
  allowWrite: string[];
  /** Exclude lines for the files that `apply` writes. */
  excludes: string[];
  /** Exclude lines for the paths that `codeassembly sync` created. */
  syncExcludes: string[];
}

/** A merge that refuses to change a file that it cannot read safely. */
export interface MergeFailure {
  ok: false;
  error: 'invalid-settings' | 'invalid-state' | 'invalid-yaml' | 'kb-binding-conflict';
  message: string;
}

/** The result of merging an owned list into an existing one. */
export interface OwnedListMerge {
  list: string[];
  owned: string[];
  added: string[];
  removed: string[];
}

/** The state of a clone that the skill has not prepared yet. */
export const EMPTY_STATE: OwnedState = { version: 1, denyRules: [], allowWrite: [], excludes: [], syncExcludes: [] };

/**
 * Declares the conduct collection under `collections.use` of `.agents/codeassembly.local.yaml`, and the source that
 * provides it under `sources` unless a source of that name is already declared, keeping everything else.
 */
export function mergeCodeassemblyLocal(
  text: string | undefined,
  source: { name: string; path: string },
): MergeFailure | { ok: true; text: string } {
  const document = parseDocument(text ?? '');
  if (document.errors.length > 0) {
    return { ok: false, error: 'invalid-yaml', message: `codeassembly.local.yaml: ${String(document.errors[0])}` };
  }
  const sources = document.get('sources');
  if (sources === undefined) {
    document.set('sources', [source]);
  } else if (isSeq(sources)) {
    const names = sources.items.map((item) => (isMap(item) ? item.get('name') : undefined));
    if (!names.includes(source.name)) sources.add(document.createNode(source));
  } else {
    return { ok: false, error: 'invalid-yaml', message: 'codeassembly.local.yaml: sources is not a list' };
  }
  const use = document.getIn(['collections', 'use']);
  if (use === undefined) {
    document.setIn(['collections', 'use'], [CONDUCT_COLLECTION]);
  } else if (isSeq(use)) {
    if (use.items.every((item) => String(isScalar(item) ? item.value : item) !== CONDUCT_COLLECTION)) {
      use.add(CONDUCT_COLLECTION);
    }
  } else {
    return { ok: false, error: 'invalid-yaml', message: 'codeassembly.local.yaml: collections.use is not a list' };
  }
  return { ok: true, text: document.toString() };
}

/** Replaces the skill's own lines in `.git/info/exclude`, appending new ones after the developer's. */
export function mergeExcludes(input: {
  text: string | undefined;
  owned: readonly string[];
  desired: readonly string[];
}): OwnedListMerge & { text: string } {
  const lines = (input.text ?? '').split('\n').filter((line, index, all) => line !== '' || index < all.length - 1);
  const merge = mergeOwnedList(lines, input.owned, input.desired);
  return { ...merge, text: merge.list.length === 0 ? '' : `${merge.list.join('\n')}\n` };
}

/**
 * Registers the engagement KB in the clone's `.agents/kb.yaml` and makes it the `default_kb`. Refuses when the file
 * already names another default that the skill did not write.
 */
export function mergeKbBinding(input: {
  text: string | undefined;
  owned: OwnedState['kb'];
  kb: { name: string; path: string };
}): MergeFailure | { ok: true; text: string } {
  const document = parseDocument(input.text ?? '');
  if (document.errors.length > 0) {
    return { ok: false, error: 'invalid-yaml', message: `kb.yaml: ${String(document.errors[0])}` };
  }
  const current = document.get('default_kb');
  if (current !== undefined && current !== input.kb.name && current !== input.owned?.name) {
    return {
      ok: false,
      error: 'kb-binding-conflict',
      message: `kb.yaml already sets default_kb to ${JSON.stringify(current)}, which this skill did not write`,
    };
  }
  if (input.owned !== undefined && input.owned.name !== input.kb.name) {
    document.deleteIn(['kbs', input.owned.name]);
  }
  if (!isMap(document.get('kbs'))) {
    document.set('kbs', {});
  }
  document.setIn(['kbs', input.kb.name, 'path'], input.kb.path);
  document.set('default_kb', input.kb.name);
  return { ok: true, text: document.toString() };
}

/**
 * Merges a desired list into an existing one: drops the entries that the skill owned and no longer wants, adds the
 * missing ones, and leaves every other entry where it is. An entry that was present before the skill wanted it stays
 * the developer's.
 */
export function mergeOwnedList(
  existing: readonly string[],
  owned: readonly string[],
  desired: readonly string[],
): OwnedListMerge {
  const desiredSet = new Set(desired);
  const removed = owned.filter((entry) => !desiredSet.has(entry) && existing.includes(entry));
  const list = existing.filter((entry) => !removed.includes(entry));
  const added: string[] = [];
  for (const entry of desired) {
    if (list.includes(entry)) continue;
    list.push(entry);
    added.push(entry);
  }
  const nowOwned = desired.filter((entry) => owned.includes(entry) || added.includes(entry));
  return { list, owned: nowOwned, added, removed };
}

/** Replaces the skill's deny rules and sandbox write grants in `.claude/settings.local.json`. */
export function mergeSettings(input: {
  text: string | undefined;
  owned: Pick<OwnedState, 'allowWrite' | 'denyRules'>;
  denyRules: readonly string[];
  allowWrite: readonly string[];
}): MergeFailure | { ok: true; text: string; deny: OwnedListMerge; allowWrite: OwnedListMerge } {
  let settings: unknown = {};
  if (input.text !== undefined) {
    try {
      settings = JSON.parse(input.text);
    } catch {
      return { ok: false, error: 'invalid-settings', message: 'settings.local.json does not parse as JSON' };
    }
  }
  if (!isRecord(settings)) {
    return { ok: false, error: 'invalid-settings', message: 'settings.local.json is not a JSON object' };
  }
  const permissions = readObject(settings, 'permissions');
  const sandbox = readObject(settings, 'sandbox');
  const filesystem = sandbox === undefined ? undefined : readObject(sandbox, 'filesystem');
  const deny = permissions === undefined ? undefined : readStrings(permissions, 'deny');
  const allowWrite = filesystem === undefined ? undefined : readStrings(filesystem, 'allowWrite');
  if (permissions === undefined || filesystem === undefined || deny === undefined || allowWrite === undefined) {
    return {
      ok: false,
      error: 'invalid-settings',
      message: 'settings.local.json has a permissions or sandbox key of an unexpected type',
    };
  }

  const denyMerge = mergeOwnedList(deny, input.owned.denyRules, input.denyRules);
  const allowMerge = mergeOwnedList(allowWrite, input.owned.allowWrite, input.allowWrite);
  permissions['deny'] = denyMerge.list;
  filesystem['allowWrite'] = allowMerge.list;
  settings['permissions'] = permissions;
  settings['sandbox'] = { ...sandbox, filesystem };
  return { ok: true, text: `${JSON.stringify(settings, null, 2)}\n`, deny: denyMerge, allowWrite: allowMerge };
}

/** Reads the state file, treating a missing file as a first run and refusing one that it cannot read. */
export function parseState(text: string | undefined): MergeFailure | { ok: true; state: OwnedState } {
  if (text === undefined) {
    return { ok: true, state: EMPTY_STATE };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid-state', message: 'the state file does not parse as JSON' };
  }
  if (!isRecord(value) || value['version'] !== 1) {
    return { ok: false, error: 'invalid-state', message: 'the state file has an unknown version' };
  }
  const lists = ['allowWrite', 'denyRules', 'excludes', 'syncExcludes'].map((key) => readStrings(value, key));
  const kb = value['kb'];
  const isKb = kb === undefined || (isRecord(kb) && typeof kb['name'] === 'string' && typeof kb['path'] === 'string');
  const [allowWrite, denyRules, excludes, syncExcludes] = lists;
  if (
    allowWrite === undefined ||
    denyRules === undefined ||
    excludes === undefined ||
    syncExcludes === undefined ||
    !isKb
  ) {
    return { ok: false, error: 'invalid-state', message: 'the state file has a field of an unexpected type' };
  }
  return {
    ok: true,
    state: {
      version: 1,
      ...(isRecord(kb) && { kb: { name: String(kb['name']), path: String(kb['path']) } }),
      denyRules,
      allowWrite,
      excludes,
      syncExcludes,
    },
  };
}

/** Serializes the state file. */
export function serializeState(state: OwnedState): string {
  return `${JSON.stringify(state, null, 2)}\n`;
}

// region | Helpers

/** Returns the object at `key`, a new empty one when the key is absent, or undefined when it holds another type. */
function readObject(parent: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = parent[key];
  if (value === undefined) return {};
  return isRecord(value) ? { ...value } : undefined;
}

/** Returns the string list at `key`, an empty one when the key is absent, or undefined when it holds another type. */
function readStrings(parent: Record<string, unknown>, key: string): string[] | undefined {
  const value = parent[key];
  if (value === undefined) return [];
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter((item): item is string => typeof item === 'string');
  return strings.length === value.length ? strings : undefined;
}

// endregion | Helpers

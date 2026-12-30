/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { basename, join } from 'node:path';
import process from 'node:process';

import type { AliasMap, KbRoot } from '@williamthorsen/kb';
import { resolveEventPath, resolveKbDir } from '@williamthorsen/kb/layout';
import { EVENT_IMPACT_LEVELS, isEventImpact } from '@williamthorsen/kb/records';
import {
  type KbObservation,
  type KbReadProblem,
  type KbStoreReader,
  openKbStore,
  updateObservation,
} from '@williamthorsen/kb/store';
import { loadAliases } from '@williamthorsen/kb/tags';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { formatMissingStoreMessage } from '../kb-shared/format-missing-store.ts';
import { formatRoleFailure } from '../kb-shared/format-role-failure.ts';
import { isSafeEventId, splitCommaList } from '../kb-shared/note-helpers.ts';
import { resolveCaptureTarget, type ResolveCaptureTargetOutcome } from '../kb-shared/resolve-capture-target.ts';
import { parseTagList } from '../kb-shared/tag-helpers.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { addAddressedBy } from './operations/add-addressed-by.ts';
import { addTag } from './operations/add-tag.ts';
import { retag } from './operations/retag.ts';
import { setImpact } from './operations/set-impact.ts';
import type { EventResult, ParsedArgs, UpdateFailure, UpdateResult } from './types.ts';

const FLAGS: readonly FlagSpec[] = [
  { name: 'store', takesValue: true },
  { name: 'add-addressed-by', takesValue: true },
  { name: 'add-tag', takesValue: true },
  { name: 'retag', takesValue: true },
  { name: 'set-impact', takesValue: true },
];

/** Executes the helper from `process.argv` and writes the JSON result, or the help under `--help`, to stdout. */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(buildHelp());
    return;
  }
  try {
    const result = await runUpdate({ argv });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = describeError(error);
    process.stderr.write(`kb-update-events: ${message}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'kb-update-events')) {
  await main();
}

/**
 * Runs the helper end to end, from argv to the edited events.
 *
 * The operation applies to each id independently, so a recoverable per-event failure becomes that id's result and never
 * aborts the others. On an invocation-level failure, `runUpdate` returns `{ ok: false, ... }` having written nothing; a
 * system failure propagates to the caller.
 *
 * @internal - Exported to allow testing.
 */
export async function runUpdate(input: { argv: readonly string[]; home?: string }): Promise<UpdateResult> {
  let args: ParsedArgs;
  try {
    args = parseArgs(input.argv);
  } catch (error) {
    return { ok: false, error: 'invalid-args', message: describeError(error) };
  }

  const resolved = await resolveCaptureTarget({
    explicitName: args.store,
    ...(input.home !== undefined && { home: input.home }),
  });
  if (!resolved.ok) {
    return resolutionFailure(resolved);
  }
  const store = resolved.store;

  // Load the alias map only for the tag operations, because the others do not canonicalize through it.
  const aliases: AliasMap =
    args.operation === 'add-tag' || args.operation === 'retag'
      ? await loadAliasesForStore(store.path)
      : new Map<string, string>();

  // Open the store once, because a memex open reads the whole store.
  const reader = await openKbStore({ root: store.path });
  const problems = createProblemLookup(reader);
  const results = await Array.fromAsync(args.ids, (id) =>
    editOne({ reader, problems, storeName: store.name, id, args, aliases }),
  );

  return { ok: true, operation: args.operation, store: store.name, results };
}

/**
 * Parses the helper's argv, throwing on any defect in it. The caller turns the throw into an `invalid-args` result.
 *
 * @internal - Exported to allow testing.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const { positionals: ids, flags } = scanFlags(argv, FLAGS);
  const raw = valueFlagMap(flags);

  const store = raw['store'] === undefined ? null : raw['store'];
  if (store === '') {
    throw new Error('--store requires a value');
  }

  const hasAddressedBy = raw['add-addressed-by'] !== undefined;
  const hasAddTag = raw['add-tag'] !== undefined;
  const hasRetag = raw['retag'] !== undefined;
  const hasSetImpact = raw['set-impact'] !== undefined;
  const operationCount = [hasAddressedBy, hasAddTag, hasRetag, hasSetImpact].filter(Boolean).length;
  if (operationCount > 1) {
    throw new Error(
      'operation flags are mutually exclusive; pass exactly one of --add-addressed-by, --add-tag, --retag, or --set-impact',
    );
  }
  if (operationCount === 0) {
    throw new Error('one operation flag is required (--add-addressed-by, --add-tag, --retag, or --set-impact)');
  }
  if (ids.length === 0) {
    throw new Error('at least one event id is required');
  }

  if (hasAddressedBy) {
    const references = splitCommaList(raw['add-addressed-by'] ?? '');
    if (references.length === 0) {
      throw new Error('--add-addressed-by requires at least one reference');
    }
    return { operation: 'add-addressed-by', store, ids, references };
  }
  if (hasAddTag) {
    const tags = parseTagList(raw['add-tag'] ?? '');
    if (tags.length === 0) {
      throw new Error('--add-tag requires at least one tag');
    }
    return { operation: 'add-tag', store, ids, tags };
  }
  if (hasRetag) {
    return { operation: 'retag', store, ids, tags: parseTagList(raw['retag'] ?? '') };
  }
  const impact = raw['set-impact'] ?? '';
  if (!isEventImpact(impact)) {
    throw new Error(`--set-impact must be one of ${EVENT_IMPACT_LEVELS.join(', ')}`);
  }
  return { operation: 'set-impact', store, ids, impact };
}

/**
 * Returns the usage text that `--help` prints.
 *
 * @internal - Exported to allow testing.
 */
export function buildHelp(): string {
  return [
    'kb-update-events: apply one curatorial edit to one or more events in a knowledge store, and print a JSON result',
    '',
    'Usage: kb-update-events --store <name|@default|@feedback> <operation> <event-id> [<event-id> ...]',
    '',
    'Arguments:',
    '  <event-id>                    The ULID of an observation (an event in the legacy layout) in the store',
    '',
    'Options:',
    '  --store <name>                A store registered in kb.yaml; @default or @feedback selects that role',
    '  -h, --help                    Print this help',
    '',
    'Operations (exactly one per invocation):',
    "  --add-addressed-by <refs>     Append the comma-separated references to each event's addressed-by list",
    "  --add-tag <tags>              Append the comma-separated tags to each event's tags, keeping the existing ones",
    "  --retag <tags>                Replace each event's tags with the comma-separated list",
    "  --set-impact <level>          Set each event's impact: low, medium, high, or critical",
    '',
    "Tags from --add-tag and --retag are canonicalized through the store's .kb/tag-aliases.yaml.",
    '',
    'Example:',
    '  kb-update-events --store @feedback --add-tag obsolete 01HZCEVENTAAAAAAAAAAAAAAAA 01HZCEVENTBBBBBBBBBBBBBBBB',
    '',
  ].join('\n');
}

// region | Helpers

/**
 * Applies the parsed operation to an observation, returning the changed record, or the record itself when nothing
 * changed.
 *
 * Every operation here is a curatorial annotation and does not stamp a timestamp. `capture-event --amend` makes a
 * substantive content edit instead.
 */
function applyOperation(record: KbObservation, args: ParsedArgs, aliases: AliasMap): KbObservation {
  switch (args.operation) {
    case 'add-addressed-by':
      return addAddressedBy(record, args.references);
    case 'add-tag':
      return addTag(record, args.tags, aliases);
    case 'retag':
      return retag(record, args.tags, aliases);
    case 'set-impact':
      return setImpact(record, args.impact);
    default: {
      const _exhaustive: never = args;
      throw new Error(`unhandled operation: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

/**
 * Returns a lookup of the store's record files that do not map onto an observation, which lists the store's
 * observations on its first call and reuses that listing for every later one.
 */
function createProblemLookup(reader: KbStoreReader): (id: string) => Promise<KbReadProblem | undefined> {
  let problems: KbReadProblem[] | undefined;
  return async (id) => {
    problems ??= (await reader.listObservations()).problems;
    return problems.find((problem) => isRecordFileOf(problem.path, id));
  };
}

/**
 * Applies the operation to a single observation id, mapping any recoverable failure onto a per-event result. It skips
 * the write when the operation returns the record itself, which signals that nothing changed, and otherwise writes the
 * curatorial fields through `kb`'s writer, which validates the record before it writes.
 */
async function editOne(input: {
  reader: KbStoreReader;
  problems: (id: string) => Promise<KbReadProblem | undefined>;
  storeName: string;
  id: string;
  args: ParsedArgs;
  aliases: AliasMap;
}): Promise<EventResult> {
  const { reader, id, args, aliases } = input;

  if (!isSafeEventId(id)) {
    return {
      ok: false,
      id,
      error: 'invalid-id',
      message: `event id "${id}" must be a bare filename stem (without path separators)`,
    };
  }

  const storePath = reader.root;
  const observation = await reader.getObservation(id);
  if (observation === undefined) {
    const problem = await input.problems(id);
    return problem === undefined
      ? { ok: false, id, error: 'not-found', message: describeNotFound({ reader, storeName: input.storeName, id }) }
      : { ok: false, id, error: 'parse', message: problem.errors.join('; ') };
  }

  const updated = applyOperation(observation, args, aliases);
  if (updated === observation) {
    return { ok: true, id, path: join(storePath, observation.path) };
  }

  const result = await updateObservation({
    root: storePath,
    id,
    changes: {
      tags: updated.tags,
      addressedBy: updated.addressedBy,
      ...(updated.impact !== undefined && { impact: updated.impact }),
    },
  });
  if (result.ok) {
    return { ok: true, id, path: join(storePath, result.record.path) };
  }
  switch (result.reason) {
    case 'not-found':
      return {
        ok: false,
        id,
        error: 'not-found',
        message: describeNotFound({ reader, storeName: input.storeName, id }),
      };
    case 'invalid':
      return { ok: false, id, error: 'validation', message: result.errors.join('; ') };
    case 'exists':
      throw new Error(`kb refused the edit of ${id} as exists: ${result.errors.join('; ')}`);
    default: {
      const _exhaustive: never = result.reason;
      throw new Error(`unhandled updateObservation refusal: ${String(_exhaustive)}`);
    }
  }
}

/** Describes an id that the store does not contain, naming the path that the legacy layout derives from it. */
function describeNotFound(input: { reader: KbStoreReader; storeName: string; id: string }): string {
  const { reader, storeName, id } = input;
  return reader.layout === 'memex'
    ? `could not find an observation with the id ${id} in store "${storeName}"`
    : `could not find an event at ${resolveEventPath({ storePath: reader.root, id })}`;
}

/**
 * Reports whether a store-relative record path names the record file of `id`: `{id}.md`, or `<slug>--{id}.md` for a
 * memex file name that leads with a slug of the title.
 */
function isRecordFileOf(path: string, id: string): boolean {
  const name = basename(path);
  return name === `${id}.md` || name.endsWith(`--${id}.md`);
}

/**
 * Loads tag aliases for a store, returning an empty map with a warning when `tag-aliases.yaml` is malformed or
 * unreadable.
 */
async function loadAliasesForStore(storePath: string): Promise<AliasMap> {
  const kbRoot: KbRoot = { path: storePath, kbDir: resolveKbDir(storePath) };
  try {
    return await loadAliases({ kbRoot });
  } catch (error) {
    const message = describeError(error);
    process.stderr.write(`kb-update-events: warning: could not load tag aliases: ${message}\n`);
    return new Map();
  }
}

/** Maps a store-resolution failure onto the helper's invocation-level failure result. */
function resolutionFailure(resolved: Extract<ResolveCaptureTargetOutcome, { ok: false }>): UpdateFailure {
  switch (resolved.reason) {
    case 'missing-store':
      return { ok: false, error: 'missing-store', message: formatMissingStoreMessage(resolved) };
    case 'not-registered':
      return {
        ok: false,
        error: 'store-not-registered',
        message:
          resolved.registryError !== undefined
            ? `could not load kb.yaml registry: ${resolved.registryError}`
            : `event store "${resolved.requestedName}" is not registered in kb.yaml`,
      };
    case 'readonly-store':
      return {
        ok: false,
        error: 'readonly-store',
        message: `event store "${resolved.name}" is marked readonly in kb.yaml; edits are refused`,
      };
    case 'no-default':
    case 'no-feedback':
      return { ok: false, ...formatRoleFailure(resolved) };
    default: {
      const _exhaustive: never = resolved;
      throw new Error(`unhandled resolveCaptureTarget failure: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

// endregion | Helpers

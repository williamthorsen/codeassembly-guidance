/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import process from 'node:process';
import type { Readable } from 'node:stream';

import type { AliasMap, KbRoot } from '@williamthorsen/kb';
import { isKbLoaderError } from '@williamthorsen/kb/config';
import { detectStoreLayout, resolveKbDir } from '@williamthorsen/kb/layout';
import { loadAliases } from '@williamthorsen/kb/tags';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { checkSharedOptIn, type SharedOptInOutcome } from '../kb-shared/check-shared-opt-in.ts';
import { formatKbResolutionFailure } from '../kb-shared/format-kb-resolution-failure.ts';
import { type ResolvedKb, resolveWritableKb } from '../kb-shared/resolve-writable-kb.ts';
import { parseTagList } from '../kb-shared/tag-helpers.ts';
import { writeNewAssertion } from '../kb-shared/write-new-assertion.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { readAll } from '../lib/stream-helpers.ts';
import { declareDomain } from './declare-domain.ts';
import { listKnowledgeBases } from './list-knowledge-bases.ts';
import { prepareNote } from './prepare-note.ts';
import { surveyKb } from './survey.ts';
import type { AddFailure, AddResult, ParsedArgs, SurveyResult, WriteArgs } from './types.ts';

const VALUE_FLAGS = ['kb', 'folder', 'diataxis', 'title', 'tags', 'domain-description', 'sources'] as const;
type ValueFlag = (typeof VALUE_FLAGS)[number];
// The flag that takes one value per use and collects every use. Its values are not comma-separated, because a URL
// can contain a comma.
const REPEATABLE_FLAG = 'sources';

/** Executes the helper from `process.argv` and writes the JSON result to stdout. */
async function main(): Promise<void> {
  try {
    const result = await runAdd({
      argv: process.argv.slice(2),
      stdin: process.stdin,
      startDir: process.cwd(),
      now: new Date(),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = describeError(error);
    process.stderr.write(`kb-add: ${message}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'kb-add')) {
  await main();
}

/**
 * Parses the helper's argv into a survey or a write invocation, throwing on an unknown flag or a missing required
 * value. The caller turns the throw into an `invalid-args` result.
 *
 * `--survey` selects the read-only survey, which takes `--kb` alone. A note-describing flag alongside it comes from a
 * caller that meant to write, so the parse fails: A survey reported for that invocation would leave the caller
 * expecting a note that nothing wrote.
 *
 * @internal - Exported to allow testing.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const raw: Partial<Record<ValueFlag, string>> = {};
  const sources: string[] = [];
  // Every flag that a survey does not accept, collected as seen, so that a stray one can be named back to the caller.
  const writeOnly = new Set<string>();
  let auto = false;
  let shared = false;
  let survey = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) {
      continue;
    }
    if (arg === '--survey') {
      survey = true;
      continue;
    }
    if (arg === '--auto') {
      auto = true;
      writeOnly.add('--auto');
      continue;
    }
    if (arg === '--shared') {
      shared = true;
      writeOnly.add('--shared');
      continue;
    }
    const matched = matchValueFlag(arg);
    if (matched === null) {
      throw new Error(`unknown flag: ${arg}`);
    }
    const { key } = matched;
    let value = matched.inlineValue;
    if (value === null) {
      value = argv[index + 1] ?? null;
      index += 1;
    }
    if (value === null || value === '' || value.startsWith('--')) {
      throw new Error(`--${key} requires a value`);
    }
    if (key === REPEATABLE_FLAG) {
      sources.push(value);
    } else {
      raw[key] = value;
    }
    if (key !== 'kb') {
      writeOnly.add(`--${key}`);
    }
  }

  if (survey) {
    if (writeOnly.size > 0) {
      throw new Error(`--survey takes only --kb; drop ${writeOnly.values().toArray().toSorted().join(', ')}`);
    }
    return { mode: 'survey', kb: raw.kb ?? null };
  }

  return buildWriteArgs({ raw, sources, auto, shared });
}

/**
 * Runs the helper end to end, from argv and stdin to a written note or a survey of the destination.
 *
 * A `--survey` invocation takes the read-only path and returns without reading stdin: The write path reads stdin to
 * EOF, so a survey falling through to it would hang on an interactive invocation.
 *
 * Every recoverable failure becomes a structured `{ ok: false, ... }` result. A system failure propagates to the
 * try/catch in `main`.
 *
 * @internal - Exported to allow testing.
 */
export async function runAdd(input: {
  argv: readonly string[];
  stdin: Readable;
  startDir: string;
  now: Date;
  home?: string;
}): Promise<AddResult | SurveyResult> {
  let args: ParsedArgs;
  try {
    args = parseArgs(input.argv);
  } catch (error) {
    return { ok: false, error: 'invalid-args', message: describeError(error) };
  }

  if (args.mode === 'survey') {
    return runSurvey({
      startDir: input.startDir,
      explicitKb: args.kb,
      ...(input.home !== undefined && { home: input.home }),
    });
  }

  const resolved = await resolveKb({
    startDir: input.startDir,
    explicitKb: args.kb,
    requireWritable: true,
    ...(input.home !== undefined && { home: input.home }),
  });
  if (!resolved.ok) {
    return resolved.failure;
  }
  const kb = resolved.kb;

  const optIn = await checkSharedOptIn({ storePath: kb.path, optedIn: args.shared });
  if (!optIn.ok) {
    return formatOptInFailure(optIn, kb);
  }

  const kbRoot = { path: kb.path, kbDir: resolveKbDir(kb.path) };
  const aliases = await loadAliasesWithWarning({ kbRoot });

  const layout = await detectStoreLayout(kb.path);
  const body = await readAll(input.stdin);
  const prepared = prepareNote({ args, aliases, now: input.now, body, layout });

  const write = await writeNewAssertion({
    storePath: kb.path,
    layout,
    folder: args.folder,
    assertion: prepared.record,
  });

  if (!write.ok) {
    switch (write.reason) {
      case 'collision':
        return {
          ok: false,
          error: 'collision',
          message: `a note already exists at the target path; pick a different title or merge into the existing note`,
          details: { existingPath: write.existingPath },
        };
      case 'invalid-args':
        return { ok: false, error: 'invalid-args', message: write.message };
      case 'invalid-title':
        return { ok: false, error: 'invalid-title', message: write.message };
      default: {
        const _exhaustive: never = write;
        throw new Error(`unhandled write refusal: ${JSON.stringify(_exhaustive)}`);
      }
    }
  }

  // Declare after the note is written, never before: A failure between the two leaves a real note in an undeclared
  // folder, which `taxonomy.undeclared` reports. The reverse order leaves a declared domain that does not contain any
  // notes, reported as `taxonomy.unused` and indistinguishable from a domain that someone declared on purpose.
  const placement = await declareDomain({
    kbPath: kb.path,
    notePath: write.path,
    layout,
    description: args.domainDescription,
    auto: args.auto,
  });

  return {
    ok: true,
    mode: 'write',
    path: write.path,
    kb,
    record: write.record,
    originalTags: prepared.originalTags,
    canonicalTags: prepared.canonicalTags,
    ...(placement !== undefined && { placement }),
  };
}

// region | Helpers

/** Assembles a write invocation from the raw flag values, applying each optional flag's default. */
function buildWriteArgs(input: {
  raw: Partial<Record<ValueFlag, string>>;
  sources: string[];
  auto: boolean;
  shared: boolean;
}): WriteArgs {
  const { raw, sources, auto, shared } = input;

  const title = raw.title;
  if (title === undefined) {
    throw new Error('--title is required');
  }

  return {
    mode: 'write',
    kb: raw.kb ?? null,
    folder: raw.folder ?? null,
    diataxis: raw.diataxis ?? null,
    title,
    tags: raw.tags === undefined ? [] : parseTagList(raw.tags),
    domainDescription: raw['domain-description'] ?? null,
    sources,
    auto,
    shared,
  };
}

/** Maps a failed shared-store check to the helper's structured error shape. */
function formatOptInFailure(outcome: Extract<SharedOptInOutcome, { ok: false }>, kb: ResolvedKb): AddFailure {
  if (outcome.reason === 'invalid-config') {
    return { ok: false, error: 'invalid-config', message: outcome.message };
  }
  const label = kb.name === null ? `at ${kb.path}` : `"${kb.name}"`;
  return {
    ok: false,
    error: 'shared-kb',
    message: `knowledge base ${label} is shared; pass --shared to write into it, after checking that the note contains nothing private`,
    details: { ...(kb.name !== null && { sharedKbName: kb.name }), sharedKbPath: kb.path },
  };
}

/**
 * Loads tag aliases, degrading a malformed or unreadable `tag-aliases.yaml` to an empty map and emitting a warning
 * to stderr so that the operator sees why canonicalization was skipped.
 */
async function loadAliasesWithWarning(input: { kbRoot: KbRoot }): Promise<AliasMap> {
  try {
    return await loadAliases({ kbRoot: input.kbRoot });
  } catch (error) {
    const message = describeError(error);
    process.stderr.write(`kb-add: warning: could not load tag aliases: ${message}\n`);
    return new Map();
  }
}

/** Matches any value-bearing flag, returning its key and any inline `=value`. */
function matchValueFlag(arg: string): { key: ValueFlag; inlineValue: string | null } | null {
  for (const key of VALUE_FLAGS) {
    if (arg === `--${key}`) {
      return { key, inlineValue: null };
    }
    if (arg.startsWith(`--${key}=`)) {
      return { key, inlineValue: arg.slice(`--${key}=`.length) };
    }
  }
  return null;
}

/**
 * Resolves the KB addressed by the invocation and maps a resolution failure to the helper's structured error shape.
 * Both paths call this function, so the survey resolves its store by exactly the rules that the write path uses; only
 * `requireWritable` differs, since a survey of a `readonly: true` store is legitimate and a write into one is not.
 */
async function resolveKb(input: {
  startDir: string;
  explicitKb: string | null;
  requireWritable: boolean;
  home?: string;
}): Promise<{ ok: true; kb: ResolvedKb } | { ok: false; failure: AddFailure }> {
  const resolved = await resolveWritableKb({
    startDir: input.startDir,
    explicitKb: input.explicitKb,
    requireWritable: input.requireWritable,
    ...(input.home !== undefined && { home: input.home }),
  });

  if (resolved.ok) {
    return { ok: true, kb: resolved.kb };
  }

  const failure: AddFailure = { ok: false, error: resolved.reason, message: formatKbResolutionFailure(resolved) };
  switch (resolved.reason) {
    case 'no-kb-resolvable': {
      const knowledgeBases = await listKnowledgeBases(input);
      return { ok: false, failure: { ...failure, details: { requestedKb: resolved.requestedKb, knowledgeBases } } };
    }
    case 'missing-destination':
    case 'no-default': {
      const knowledgeBases = await listKnowledgeBases(input);
      return { ok: false, failure: { ...failure, details: { knowledgeBases } } };
    }
    case 'readonly-kb':
      return {
        ok: false,
        failure: { ...failure, details: { readonlyKbName: resolved.kbName, readonlyKbPath: resolved.kbPath } },
      };
    default: {
      const _exhaustive: never = resolved;
      throw new Error(`unhandled resolveWritableKb failure: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

/**
 * Runs the read-only survey. A malformed `store.yaml`, `.kb/config.yaml`, or `.kb/taxonomy.yaml` is a defect that the
 * operator can fix, so it is returned as a structured `invalid-config`; any other throw is a system failure and
 * propagates.
 */
async function runSurvey(input: { startDir: string; explicitKb: string | null; home?: string }): Promise<SurveyResult> {
  const resolved = await resolveKb({ ...input, requireWritable: false });
  if (!resolved.ok) {
    return resolved.failure;
  }

  try {
    const [survey, knowledgeBases] = await Promise.all([
      surveyKb({ kbPath: resolved.kb.path }),
      listKnowledgeBases(input),
    ]);
    return { ok: true, mode: 'survey', kb: resolved.kb, ...survey, knowledgeBases };
  } catch (error) {
    if (isKbLoaderError(error)) {
      return { ok: false, error: 'invalid-config', message: error.message };
    }
    throw error;
  }
}

// endregion | Helpers

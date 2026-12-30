/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { join } from 'node:path';
import process from 'node:process';
import type { Readable } from 'node:stream';

import { detectStoreLayout, resolveEventPath } from '@williamthorsen/kb/layout';
import { EVENT_IMPACT_LEVELS, type EventImpact, isEventImpact } from '@williamthorsen/kb/records';
import { type ObservationChanges, updateObservation } from '@williamthorsen/kb/store';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { ulid } from 'ulid';

import { checkSharedOptIn } from '../kb-shared/check-shared-opt-in.ts';
import { formatMissingStoreMessage } from '../kb-shared/format-missing-store.ts';
import { formatRoleFailure } from '../kb-shared/format-role-failure.ts';
import { formatUtcTimestamp, isSafeEventId, toObservationBody } from '../kb-shared/note-helpers.ts';
import { resolveCaptureTarget } from '../kb-shared/resolve-capture-target.ts';
import { parseTagList } from '../kb-shared/tag-helpers.ts';
import { writeNewObservation } from '../kb-shared/write-new-observation.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { readAll } from '../lib/stream-helpers.ts';
import type { SharedGit } from '../shared/git.ts';
import { resolveRepo } from '../shared/resolve-repo.ts';
import { resolveSession } from '../shared/resolve-session.ts';
import { prepareEvent } from './prepare-event.ts';
import type { CaptureContext, CaptureResult, ParsedArgs } from './types.ts';

const FLAGS: readonly FlagSpec[] = [
  { name: 'store', takesValue: true },
  { name: 'summary', takesValue: true },
  { name: 'skill', takesValue: true },
  { name: 'model', takesValue: true },
  { name: 'harness', takesValue: true },
  { name: 'tags', takesValue: true },
  { name: 'impact', takesValue: true },
  { name: 'amend', takesValue: true },
  { name: 'shared', takesValue: false },
];

/** Executes the helper from `process.argv` and writes the JSON result to stdout. */
async function main(): Promise<void> {
  try {
    const result = await runCapture({
      argv: process.argv.slice(2),
      stdin: process.stdin,
      cwd: process.cwd(),
      env: process.env,
      now: new Date(),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = describeError(error);
    process.stderr.write(`capture-event: ${message}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'capture-event')) {
  await main();
}

/**
 * Runs the helper end to end, from the invocation's argv and stdin to the written event.
 *
 * On a recoverable failure, the function returns `{ ok: false, error, message }` having written nothing. A system
 * failure (out of disk, permission denied) propagates instead, for `main` to report on stderr before exiting non-zero.
 *
 * @internal - Exported to allow testing.
 */
export async function runCapture(input: {
  argv: readonly string[];
  stdin: Readable;
  cwd: string;
  env: NodeJS.ProcessEnv;
  git?: SharedGit;
  now: Date;
  home?: string;
}): Promise<CaptureResult> {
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
          message: `event store "${resolved.name}" is marked readonly in kb.yaml; captures are refused`,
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
  const store = resolved.store;

  // An amend addresses an event already in this store, so only a fresh capture can route a record to the wrong one.
  if (args.amend === null) {
    const optIn = await checkSharedOptIn({ storePath: store.path, optedIn: args.shared });
    if (!optIn.ok) {
      return optIn.reason === 'invalid-config'
        ? { ok: false, error: 'invalid-config', message: optIn.message }
        : {
            ok: false,
            error: 'shared-store',
            message: `event store "${store.name}" is shared; pass --shared to capture into it, after checking that the event contains nothing private`,
          };
    }
  }

  const body = await readAll(input.stdin);

  if (args.amend !== null) {
    return amendEvent({ args, store, body });
  }

  const session = resolveSession(input.env);
  const repo = await resolveRepo(input.cwd, input.git);
  const context: CaptureContext = {
    cwd: input.cwd,
    ...(session !== undefined && { session }),
    ...(repo !== undefined && { repo }),
  };

  const observation = prepareEvent({
    args,
    context,
    id: ulid(),
    capturedAt: formatUtcTimestamp(input.now),
    body,
  });
  const written = await writeNewObservation({ storePath: store.path, observation });
  if (!written.ok) {
    return {
      ok: false,
      error: 'schema-validation',
      message: `event did not pass validation: ${written.errors.join('; ')}`,
      errors: written.errors,
    };
  }

  return { ok: true, id: observation.id, capturedAt: written.capturedAt, path: written.path, store: store.name };
}

/**
 * Parses the helper's argv, throwing on any defect in it. The caller turns the throw into an `invalid-args` result.
 * The event body comes from stdin rather than the command line, so the layout is flag-only.
 *
 * @internal - Exported to allow testing.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const { positionals, flags } = scanFlags(argv, FLAGS);
  if (positionals[0] !== undefined) {
    throw new Error(`unexpected argument: ${positionals[0]}`);
  }
  const raw = valueFlagMap(flags);
  for (const [name, value] of Object.entries(raw)) {
    if (value === '') {
      throw new Error(`--${name} requires a value`);
    }
  }

  const summary = raw['summary'];
  if (summary === undefined) {
    throw new Error('--summary is required');
  }

  let impact: EventImpact | null = null;
  if (raw['impact'] !== undefined) {
    if (!isEventImpact(raw['impact'])) {
      throw new Error(`--impact must be one of ${EVENT_IMPACT_LEVELS.join(', ')}`);
    }
    impact = raw['impact'];
  }

  const amend = raw['amend'] ?? null;
  if (amend !== null && !isSafeEventId(amend)) {
    throw new Error(`--amend id "${amend}" must be a bare filename stem, without a path separator`);
  }

  return {
    store: raw['store'] ?? null,
    summary,
    skill: raw['skill'] ?? null,
    model: raw['model'] ?? null,
    harness: raw['harness'] ?? null,
    tags: raw['tags'] === undefined ? [] : parseTagList(raw['tags']),
    impact,
    amend,
    shared: flags.some((flag) => flag.name === 'shared'),
  };
}

// region | Helpers

/**
 * Amends an existing observation in place, in the layout that the store has, through `kb`'s writer, which keeps its
 * file name and its provenance fields.
 */
async function amendEvent(input: {
  args: ParsedArgs;
  store: { name: string; path: string };
  body: string;
}): Promise<CaptureResult> {
  const { args, store, body } = input;
  const id = args.amend;
  if (id === null) {
    throw new Error('amendEvent called without an --amend id');
  }

  const result = await updateObservation({ root: store.path, id, changes: buildAmendChanges(args, body) });
  if (result.ok) {
    return {
      ok: true,
      id,
      capturedAt: result.record.createdAt,
      path: join(store.path, result.record.path),
      store: store.name,
    };
  }

  const isMemex = (await detectStoreLayout(store.path)) === 'memex';
  const eventPath = resolveEventPath({ storePath: store.path, id });
  switch (result.reason) {
    case 'not-found':
      return {
        ok: false,
        error: 'amend-not-found',
        message: isMemex
          ? `could not find an observation with the id ${id} in store "${store.name}"`
          : `could not find an event to amend at ${eventPath}`,
      };
    case 'invalid':
      return {
        ok: false,
        error: 'amend-parse',
        message: isMemex
          ? `observation ${id} in store "${store.name}" is not a valid observation: ${result.errors.join('; ')}`
          : `event at ${eventPath} is not a valid event: ${result.errors.join('; ')}`,
      };
    case 'exists':
      throw new Error(`kb refused the amend as exists: ${result.errors.join('; ')}`);
    default: {
      const _exhaustive: never = result.reason;
      throw new Error(`unhandled updateObservation refusal: ${String(_exhaustive)}`);
    }
  }
}

/**
 * Builds the changes of an amend: The invocation supplies `title` and `body`, and overrides `skill`, `model`, `tags`,
 * and `impact` only when it supplies them. Clearing a curatorial field belongs to its own mutator in
 * `kb-update-events`, so an omitted flag leaves the key out and keeps the existing value.
 */
function buildAmendChanges(args: ParsedArgs, body: string): ObservationChanges {
  const extra: Record<string, unknown> = {};
  if (args.skill !== null) {
    extra['skill'] = args.skill;
  }
  if (args.model !== null) {
    extra['model'] = args.model;
  }
  return {
    title: args.summary,
    body: toObservationBody(body),
    ...(args.tags.length > 0 && { tags: args.tags }),
    ...(args.impact !== null && { impact: args.impact }),
    ...(Object.keys(extra).length > 0 && { extra }),
  };
}

// endregion | Helpers

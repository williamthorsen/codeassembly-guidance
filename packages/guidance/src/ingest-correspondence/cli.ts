/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import process from 'node:process';
import type { Readable } from 'node:stream';

import type { AliasMap } from '@williamthorsen/kb';
import { resolveKbDir } from '@williamthorsen/kb/layout';
import { writeSource } from '@williamthorsen/kb/sources';
import { loadAliases } from '@williamthorsen/kb/tags';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { checkSharedOptIn } from '../kb-shared/check-shared-opt-in.ts';
import { formatKbResolutionFailure } from '../kb-shared/format-kb-resolution-failure.ts';
import { type ResolvedKb, resolveWritableKb } from '../kb-shared/resolve-writable-kb.ts';
import { parseTagList } from '../kb-shared/tag-helpers.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { readAll } from '../lib/stream-helpers.ts';
import { EXPECTED_ASSERTIONS_FIELD, readIngestionStatus } from './ingestion-status.ts';
import { type ParsedInvocation, parseInvocation, single } from './parse-invocation.ts';
import { type Feed, isSupportedChannel, readFeeds } from './read-feeds.ts';
import { writeAssertion } from './write-assertion.ts';

/** A structured failure, printed as the helper's result. */
export interface IngestFailure {
  ok: false;
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Any result that the helper prints. */
export type IngestResult = ({ ok: true } & Record<string, unknown>) | IngestFailure;

/** Executes the helper from `process.argv` and writes the JSON result to stdout. */
async function main(): Promise<void> {
  try {
    const result = await runIngest({
      argv: process.argv.slice(2),
      stdin: process.stdin,
      startDir: process.cwd(),
      now: new Date(),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`ingest-correspondence: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'ingest-correspondence')) {
  await main();
}

/**
 * Runs one subcommand end to end, from argv and stdin to a JSON result. Only the write subcommands read stdin. Every
 * recoverable failure becomes a structured `{ ok: false, ... }` result; a system failure propagates to `main`.
 *
 * @internal - Exported to allow testing.
 */
export async function runIngest(input: {
  argv: readonly string[];
  stdin: Readable;
  startDir: string;
  now: Date;
  home?: string;
}): Promise<IngestResult> {
  let parsed: ParsedInvocation;
  try {
    parsed = parseInvocation(input.argv);
  } catch (error) {
    return { ok: false, error: 'invalid-args', message: describeError(error) };
  }

  const feedsOutcome = await readFeeds({ projectDir: input.startDir });
  if (!feedsOutcome.ok) {
    return feedsOutcome;
  }
  const context = { startDir: input.startDir, ...(input.home !== undefined && { home: input.home }) };

  if (parsed.subcommand === 'feeds') {
    return { ok: true, feeds: await Promise.all(feedsOutcome.feeds.map((feed) => describeFeed(feed, context))) };
  }

  const target = await resolveFeedTarget({ feeds: feedsOutcome.feeds, name: single(parsed, 'feed'), context });
  if (!target.ok) {
    return target;
  }

  switch (parsed.subcommand) {
    case 'status': {
      const ids = parsed.values.get('id') ?? [];
      const invalid = ids.find((id) => !isExternalIdOf(target.feed, id));
      if (invalid !== undefined) {
        return invalidExternalId(target.feed, invalid);
      }
      return { ok: true, statuses: await readIngestionStatus({ storePath: target.kb.path, externalIds: ids }) };
    }
    case 'write-source':
      return runWriteSource({ parsed, target, stdin: input.stdin });
    case 'write-assertion':
      return runWriteAssertion({ parsed, target, stdin: input.stdin, now: input.now });
    default: {
      const _exhaustive: never = parsed.subcommand;
      throw new Error(`unhandled subcommand: ${String(_exhaustive)}`);
    }
  }
}

// region | Helpers

/** A feed resolved to its writable destination. */
interface FeedTarget {
  ok: true;
  feed: Feed;
  kb: ResolvedKb;
}

/** Refuses a write into a shared store without `--shared`, and a store whose config cannot be read. */
async function checkWriteAllowed(target: FeedTarget, shared: boolean): Promise<IngestFailure | undefined> {
  const optIn = await checkSharedOptIn({ storePath: target.kb.path, optedIn: shared });
  if (optIn.ok) {
    return undefined;
  }
  if (optIn.reason === 'invalid-config') {
    return { ok: false, error: 'invalid-config', message: optIn.message };
  }
  return {
    ok: false,
    error: 'shared-kb',
    message: `knowledge base "${target.feed.kb}" is shared; pass --shared to write into it, after checking that the record contains nothing private`,
  };
}

/** Describes one feed for `feeds`: whether the helper can ingest it, and where it goes. */
async function describeFeed(
  feed: Feed,
  context: { startDir: string; home?: string },
): Promise<Record<string, unknown>> {
  const base = { name: feed.name, channel: feed.channel, query: feed.query, kb: feed.kb };
  if (!isSupportedChannel(feed.channel)) {
    return { ...base, supported: false, reason: `channel "${feed.channel}" is not supported; email is the only one` };
  }
  const resolved = await resolveWritableKb({ ...context, explicitKb: feed.kb, requireWritable: true });
  if (!resolved.ok) {
    return { ...base, supported: false, reason: formatKbResolutionFailure(resolved) };
  }
  const visibility = await checkSharedOptIn({ storePath: resolved.kb.path, optedIn: true });
  if (!visibility.ok) {
    return {
      ...base,
      supported: false,
      reason: visibility.reason === 'invalid-config' ? visibility.message : visibility.reason,
    };
  }
  return { ...base, supported: true, kbPath: resolved.kb.path, visibility: visibility.visibility };
}

/** Reports a malformed external identifier for a feed. */
function invalidExternalId(feed: Feed, id: string): IngestFailure {
  return {
    ok: false,
    error: 'invalid-args',
    message: `external identifier "${id}" must be "${feed.channel}:", a lowercase connector name, ":", and the connector's message ID`,
  };
}

/** Reports whether an identifier is namespaced by the feed's channel and a lowercase connector name. */
function isExternalIdOf(feed: Feed, id: string): boolean {
  const prefix = `${feed.channel}:`;
  return id.startsWith(prefix) && /^[a-z][\da-z-]*:\S+$/u.test(id.slice(prefix.length));
}

/** Loads a store's tag aliases, degrading a malformed file to an empty map with a warning on stderr. */
async function loadAliasesWithWarning(storePath: string): Promise<AliasMap> {
  try {
    return await loadAliases({ kbRoot: { path: storePath, kbDir: resolveKbDir(storePath) } });
  } catch (error) {
    process.stderr.write(`ingest-correspondence: warning: could not load tag aliases: ${describeError(error)}\n`);
    return new Map();
  }
}

/** Resolves `--feed` to a configured, supported feed and its writable destination KB. */
async function resolveFeedTarget(input: {
  feeds: readonly Feed[];
  name: string;
  context: { startDir: string; home?: string };
}): Promise<FeedTarget | IngestFailure> {
  const feed = input.feeds.find((candidate) => candidate.name === input.name);
  if (feed === undefined) {
    return {
      ok: false,
      error: 'unknown-feed',
      message: `correspondence.feeds does not declare a feed named "${input.name}"`,
      details: { feeds: input.feeds.map((candidate) => candidate.name) },
    };
  }
  if (!isSupportedChannel(feed.channel)) {
    return {
      ok: false,
      error: 'unsupported-channel',
      message: `channel "${feed.channel}" is not supported; email is the only one`,
    };
  }
  const resolved = await resolveWritableKb({ ...input.context, explicitKb: feed.kb, requireWritable: true });
  if (!resolved.ok) {
    return { ok: false, error: resolved.reason, message: formatKbResolutionFailure(resolved) };
  }
  return { ok: true, feed, kb: resolved.kb };
}

/** Writes the source record of one message, with its document read from stdin unchanged. */
async function runWriteSource(input: {
  parsed: ParsedInvocation;
  target: FeedTarget;
  stdin: Readable;
}): Promise<IngestResult> {
  const { parsed, target } = input;
  const externalId = single(parsed, 'id');
  if (!isExternalIdOf(target.feed, externalId)) {
    return invalidExternalId(target.feed, externalId);
  }
  const assertionCount = single(parsed, 'assertions');
  if (!/^\d{1,6}$/u.test(assertionCount)) {
    return { ok: false, error: 'invalid-args', message: '--assertions must be a non-negative integer' };
  }
  const expectedAssertions = Number(assertionCount);
  const refused = await checkWriteAllowed(target, parsed.shared);
  if (refused !== undefined) {
    return refused;
  }

  const document = await readAll(input.stdin);
  const title = parsed.values.get('title')?.[0];
  let written;
  try {
    written = await writeSource({
      storePath: target.kb.path,
      source: {
        externalId,
        date: single(parsed, 'date'),
        author: single(parsed, 'author'),
        recipients: parsed.values.get('recipient') ?? [],
        ...(title !== undefined && { title }),
        extra: { [EXPECTED_ASSERTIONS_FIELD]: expectedAssertions },
        document,
      },
    });
  } catch (error) {
    return { ok: false, error: 'invalid-source', message: describeError(error) };
  }
  return { ok: true, status: written.status, path: written.path, link: written.link };
}

/** Writes one assertion derived from a source record, with its statement read from stdin. */
async function runWriteAssertion(input: {
  parsed: ParsedInvocation;
  target: FeedTarget;
  stdin: Readable;
  now: Date;
}): Promise<IngestResult> {
  const { parsed, target } = input;
  const externalId = single(parsed, 'source');
  if (!isExternalIdOf(target.feed, externalId)) {
    return invalidExternalId(target.feed, externalId);
  }
  const refused = await checkWriteAllowed(target, parsed.shared);
  if (refused !== undefined) {
    return refused;
  }

  const statement = await readAll(input.stdin);
  if (statement.trim() === '') {
    return { ok: false, error: 'invalid-args', message: 'the assertion statement on stdin is empty' };
  }
  const tags = parsed.values.get('tags')?.[0];
  return writeAssertion({
    storePath: target.kb.path,
    assertion: {
      externalId,
      quote: single(parsed, 'quote'),
      statement,
      title: single(parsed, 'title'),
      diataxis: parsed.values.get('diataxis')?.[0] ?? null,
      folder: parsed.values.get('folder')?.[0] ?? null,
      tags: tags === undefined ? [] : parseTagList(tags),
    },
    aliases: await loadAliasesWithWarning(target.kb.path),
    now: input.now,
  });
}

// endregion | Helpers

import { join } from 'node:path';

import type { AliasMap, Finding } from '@williamthorsen/kb';
import { resolveKbDir } from '@williamthorsen/kb/layout';
import {
  type KbObservation,
  type KbStoredAssertion,
  type KbStoreReader,
  type KbWriteResult,
  openKbStore,
  updateAssertion,
  updateObservation,
} from '@williamthorsen/kb/store';
import { canonicalize, loadAliases } from '@williamthorsen/kb/tags';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { dedupeInOrder } from '../../kb-shared/note-helpers.ts';
import type { AppliedFix } from '../types.ts';

/**
 * Canonicalizes the tags of each record of a memex store that has a `tag-alias` finding, in finding-path order, and
 * writes them through `kb`'s writer for the record's type. A record that neither writer accepts gets an `ok: false`
 * fix and is not written. A record whose tags are already canonical is skipped, which keeps a repeated run a no-op.
 */
export async function canonicalizeMemexTags(input: {
  kbPath: string;
  findings: readonly Finding[];
}): Promise<AppliedFix[]> {
  const affectedPaths = [
    ...new Set(input.findings.filter((finding) => finding.rule === 'tag-alias').map((finding) => finding.path)),
  ].toSorted();
  if (affectedPaths.length === 0) {
    return [];
  }

  const root = input.kbPath;
  const aliases = await loadAliases({ kbRoot: { path: root, kbDir: resolveKbDir(root) } });
  const index = await indexRecords(await openKbStore({ root }));
  const fixes: AppliedFix[] = [];
  for (const path of affectedPaths) {
    const fix = await canonicalizeRecord({ root, path, entry: index.get(path), aliases });
    if (fix !== null) fixes.push(fix);
  }
  return fixes;
}

// region | Helpers

/** What the store's reader found at a record path. */
type IndexEntry =
  | { kind: 'assertion'; record: KbStoredAssertion }
  | { kind: 'observation'; record: KbObservation }
  | { kind: 'source' }
  | { kind: 'problem'; errors: string[] };

/** Returns the fix for one record path, or `null` when its tags are already canonical. */
async function canonicalizeRecord(input: {
  root: string;
  path: string;
  entry: IndexEntry | undefined;
  aliases: AliasMap;
}): Promise<AppliedFix | null> {
  const { root, path, entry } = input;
  if (entry === undefined || entry.kind === 'source' || entry.kind === 'problem') {
    return { path, rule: 'tag-alias', ok: false, operation: 'none', message: describeNotApplicable(entry) };
  }

  const tags = dedupeInOrder(entry.record.tags.map((tag) => canonicalize(tag, input.aliases)));
  if (sameTags(tags, entry.record.tags)) {
    return null;
  }

  const operation = entry.kind === 'assertion' ? 'updateAssertion' : 'updateObservation';
  try {
    const written: KbWriteResult<unknown> =
      entry.kind === 'assertion'
        ? await updateAssertion({ root, path: entry.record.path, changes: { tags } })
        : await updateObservation({ root, id: entry.record.id, changes: { tags } });
    if (!written.ok) {
      return {
        path,
        rule: 'tag-alias',
        ok: false,
        operation,
        message: `${written.reason}: ${written.errors.join('; ')}`,
      };
    }
    return { path, rule: 'tag-alias', ok: true, operation };
  } catch (error) {
    return { path, rule: 'tag-alias', ok: false, operation, message: describeError(error) };
  }
}

/** Explains why the tag fix does not apply to a path that is not an assertion or an observation of the store. */
function describeNotApplicable(entry: IndexEntry | undefined): string {
  if (entry?.kind === 'source') {
    return "kb does not write a source's tags; not written";
  }
  if (entry?.kind === 'problem') {
    return `the store's reader cannot map this record: ${entry.errors.join('; ')}; not written`;
  }
  return 'the store does not read this file as an assertion or an observation; not written';
}

/** Maps the absolute path of each record that the reader lists, or cannot map, to what it found there. */
async function indexRecords(reader: KbStoreReader): Promise<Map<string, IndexEntry>> {
  const [assertions, observations, sources] = await Promise.all([
    reader.listAssertions(),
    reader.listObservations(),
    reader.listSources(),
  ]);
  const index = new Map<string, IndexEntry>();
  for (const problem of [...assertions.problems, ...observations.problems, ...sources.problems]) {
    index.set(join(reader.root, problem.path), { kind: 'problem', errors: problem.errors });
  }
  for (const record of sources.records) {
    index.set(join(reader.root, record.path), { kind: 'source' });
  }
  for (const record of observations.records) {
    index.set(join(reader.root, record.path), { kind: 'observation', record });
  }
  for (const record of assertions.records) {
    index.set(join(reader.root, record.path), { kind: 'assertion', record });
  }
  return index;
}

/** Reports whether two tag lists hold the same tags in the same order. */
function sameTags(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, index) => tag === b[index]);
}

// endregion | Helpers

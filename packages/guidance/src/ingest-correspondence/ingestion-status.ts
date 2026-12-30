import path from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { asStringList } from '@williamthorsen/kb/note-io';
import { findSource, type FindSourceResult } from '@williamthorsen/kb/sources';

import { readStoreAssertions } from '../kb-shared/read-store-assertions.ts';

/** The source-record field in which `write-source --assertions` records how many assertions the message yields. */
export const EXPECTED_ASSERTIONS_FIELD = 'assertions';

/**
 * Where one message stands in a store: `new` when the store does not contain it, `done` when as many assertions cite
 * its source record as the record expects, `uncited` when none does, and `partial` when some do, listed in
 * `citedBy`. A record without an expected count is `done` once any assertion cites it.
 */
export type MessageStatus =
  | { externalId: string; status: 'new' }
  | { externalId: string; status: 'uncited' | 'done'; path: string; link: string }
  | { externalId: string; status: 'partial'; path: string; link: string; citedBy: string[] };

/** An assertion file that the store's reader could not map, and so whose citations are not counted. */
export interface UnreadableAssertion {
  path: string;
  errors: string[];
}

/**
 * Reports the status of each external identifier in the store, reading the store's assertions once per call, and
 * each assertion that could not be read, any of which may cite a message reported as `uncited` or `partial`.
 */
export async function readIngestionStatus(input: {
  storePath: string;
  externalIds: readonly string[];
}): Promise<{ statuses: MessageStatus[]; problems: UnreadableAssertion[] }> {
  const store = await readStoreAssertions({ storePath: input.storePath });
  const citations = new Map<string, string[]>();
  for (const assertion of store.assertions) {
    const sources = asStringList(assertion.extra['sources']) ?? [];
    for (const source of sources) {
      const key = buildCitationKey(source, store.layout);
      citations.set(key, [...(citations.get(key) ?? []), assertion.path]);
    }
  }

  const statuses: MessageStatus[] = [];
  for (const externalId of input.externalIds) {
    const found = await findSource({ storePath: input.storePath, externalId });
    if (found.status === 'absent') {
      statuses.push({ externalId, status: 'new' });
      continue;
    }
    const citedBy = citations.get(buildSourceKey(found, store.layout)) ?? [];
    const expected = found.record.extra[EXPECTED_ASSERTIONS_FIELD];
    const required = typeof expected === 'number' ? expected : 1;
    const located = { externalId, path: found.path, link: found.link };
    if (citedBy.length >= required) {
      statuses.push({ ...located, status: 'done' });
    } else if (citedBy.length === 0) {
      statuses.push({ ...located, status: 'uncited' });
    } else {
      statuses.push({ ...located, status: 'partial', citedBy });
    }
  }
  return { statuses, problems: store.problems.map((problem) => ({ path: problem.path, errors: problem.errors })) };
}

// region | Helpers

/** The length of a ULID, which ends a memex reference and a memex record's file stem. */
const ULID_LENGTH = 26;

/**
 * Keys an assertion's `sources` entry: the link as written in a legacy store, and the ULID that ends the reference in
 * a memex store, whose entries are `[<slug>--]<ULID>` references rather than the links that `findSource` returns.
 */
function buildCitationKey(source: string, layout: StoreLayout): string {
  if (layout === 'legacy') {
    return source;
  }
  const target = source.startsWith('[[') && source.endsWith(']]') ? source.slice(2, -2) : source;
  return target.slice(-ULID_LENGTH);
}

/** Keys a found source on the same terms as {@link buildCitationKey}. */
function buildSourceKey(found: Extract<FindSourceResult, { status: 'present' }>, layout: StoreLayout): string {
  return layout === 'legacy' ? found.link : path.basename(found.relativePath, '.md').slice(-ULID_LENGTH);
}

// endregion | Helpers

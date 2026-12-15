import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { resolveAssertionsDir } from '@williamthorsen/kb/layout';
import { asStringList, readNote } from '@williamthorsen/kb/note-io';
import { findSource } from '@williamthorsen/kb/sources';

import { isEnoent } from '../lib/type-guards.ts';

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

/** Reports the status of each external identifier in the store, reading the store's assertions once per call. */
export async function readIngestionStatus(input: {
  storePath: string;
  externalIds: readonly string[];
}): Promise<MessageStatus[]> {
  const citations = await readCitations(input.storePath);
  const statuses: MessageStatus[] = [];
  for (const externalId of input.externalIds) {
    const found = await findSource({ storePath: input.storePath, externalId });
    if (found.status === 'absent') {
      statuses.push({ externalId, status: 'new' });
      continue;
    }
    const citedBy = citations.get(found.link) ?? [];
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
  return statuses;
}

// region | Helpers

/** Maps each source link that an assertion in the store cites to the paths of the assertions that cite it. */
async function readCitations(storePath: string): Promise<Map<string, string[]>> {
  const assertionsDir = resolveAssertionsDir(storePath);
  let entries: string[];
  try {
    entries = await readdir(assertionsDir, { recursive: true });
  } catch (error) {
    if (isEnoent(error)) {
      return new Map();
    }
    throw error;
  }

  const citations = new Map<string, string[]>();
  for (const entry of entries) {
    if (!entry.endsWith('.md')) {
      continue;
    }
    const notePath = path.join(assertionsDir, entry);
    const note = await readNote(notePath);
    const sources = asStringList(note.fields['sources']) ?? [];
    for (const source of sources) {
      citations.set(source, [...(citations.get(source) ?? []), notePath]);
    }
  }
  return citations;
}

// endregion | Helpers

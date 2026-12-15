import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { resolveAssertionsDir } from '@williamthorsen/kb/layout';
import { asStringList, readNote } from '@williamthorsen/kb/note-io';
import { findSource } from '@williamthorsen/kb/sources';

import { isEnoent } from '../lib/type-guards.ts';

/** The source-record field with which `write-source --no-terms` declares that a message states no terms. */
export const NO_TERMS_FIELD = 'no-terms';

/**
 * Where one message stands in a store: `new` when the store does not contain it, `uncited` when its source record
 * exists but no assertion cites it, and `done` when an assertion cites it or its record declares that it does not
 * state any term.
 */
export type MessageStatus =
  | { externalId: string; status: 'new' }
  | { externalId: string; status: 'uncited' | 'done'; path: string; link: string };

/** Reports the status of each external identifier in the store, reading the store's assertions once per call. */
export async function readIngestionStatus(input: {
  storePath: string;
  externalIds: readonly string[];
}): Promise<MessageStatus[]> {
  const citedLinks = await readCitedLinks(input.storePath);
  const statuses: MessageStatus[] = [];
  for (const externalId of input.externalIds) {
    const found = await findSource({ storePath: input.storePath, externalId });
    if (found.status === 'absent') {
      statuses.push({ externalId, status: 'new' });
      continue;
    }
    statuses.push({
      externalId,
      status: citedLinks.has(found.link) || found.record.extra[NO_TERMS_FIELD] === true ? 'done' : 'uncited',
      path: found.path,
      link: found.link,
    });
  }
  return statuses;
}

// region | Helpers

/** Collects every `sources` entry of every assertion in the store. */
async function readCitedLinks(storePath: string): Promise<Set<string>> {
  const assertionsDir = resolveAssertionsDir(storePath);
  let entries: string[];
  try {
    entries = await readdir(assertionsDir, { recursive: true });
  } catch (error) {
    if (isEnoent(error)) {
      return new Set();
    }
    throw error;
  }

  const links = new Set<string>();
  for (const entry of entries) {
    if (!entry.endsWith('.md')) {
      continue;
    }
    const note = await readNote(path.join(assertionsDir, entry));
    const sources = asStringList(note.fields['sources']) ?? [];
    for (const source of sources) {
      links.add(source);
    }
  }
  return links;
}

// endregion | Helpers

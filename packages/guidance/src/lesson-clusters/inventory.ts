import { readdir } from 'node:fs/promises';

import { readNote } from '@williamthorsen/kb/note-io';
import { type KbEvent, parseEvent } from '@williamthorsen/kb/records';
import type { KbObservation } from '@williamthorsen/kb/store';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { readStoreObservations } from '../kb-shared/read-store-observations.ts';
import { isEnoent } from '../lib/type-guards.ts';
import { findLatestDeferral } from './deferral.ts';
import type { Inventory, InventoryEntry, SkippedEvent } from './types.ts';

/** The tag that marks an event as feedback on agent guidance. */
const FEEDBACK_TAG = 'feedback';

/** The tag that marks an event that an earlier triage set aside. */
const DEFERRED_TAG = 'deferred';

/** The standard disposition tags that take an event out of consideration for good. */
const CLOSED_TAGS: ReadonlySet<string> = new Set(['obsolete', 'rejected']);

/** The longest excerpt, in characters, that the clusterer receives for one event. */
export const EXCERPT_LIMIT = 400;

/**
 * Reads every observation in the store, in capture order, and returns the feedback events that a clustering pass
 * groups. The pool contains the events not addressed by anything; `deferred` contains the events whose only references
 * are triage artifacts that deferred them. A record file that the store's reader reports as a problem is listed in
 * `skipped` rather than failing the inventory.
 */
export async function buildInventory(input: { storeName: string; storePath: string }): Promise<Inventory> {
  const { observations, problems } = await readStoreObservations({ storePath: input.storePath });

  const pool: InventoryEntry[] = [];
  const deferred: InventoryEntry[] = [];
  const skipped: SkippedEvent[] = problems.map((problem) => ({
    file: problem.path,
    message: problem.errors.join('; '),
  }));

  for (const event of observations) {
    if (!event.tags.includes(FEEDBACK_TAG) || event.tags.some((tag) => CLOSED_TAGS.has(tag))) {
      continue;
    }
    if (event.addressedBy.length === 0) {
      pool.push(toEntry(event));
      continue;
    }
    if (!event.tags.includes(DEFERRED_TAG)) {
      continue;
    }
    const deferredAt = findLatestDeferral(event.addressedBy);
    if (deferredAt !== null) {
      deferred.push({ ...toEntry(event), deferredAt });
    }
  }

  return { store: input.storeName, pool, deferred, skipped };
}

/** Returns the first paragraph of `body`, with its whitespace collapsed, cut to {@link EXCERPT_LIMIT} characters. */
export function buildExcerpt(body: string): string {
  const paragraph =
    body
      .trim()
      .split(/\n\s*\n/, 1)[0]
      ?.replaceAll(/\s+/g, ' ') ?? '';
  return paragraph.length <= EXCERPT_LIMIT ? paragraph : `${paragraph.slice(0, EXCERPT_LIMIT - 1)}…`;
}

/** Lists the store's event files in name order, which is capture order for ULID ids; a missing directory is empty. */
export async function listEventFiles(eventsDir: string): Promise<string[]> {
  try {
    const names = await readdir(eventsDir);
    return names.filter((name) => name.endsWith('.md')).toSorted();
  } catch (error) {
    if (isEnoent(error)) {
      return [];
    }
    throw error;
  }
}

/** Reads and parses one event file, mapping a read or validation defect onto a message. */
export async function loadEvent(
  filePath: string,
): Promise<{ ok: true; event: KbEvent } | { ok: false; message: string }> {
  let read;
  try {
    read = await readNote(filePath);
  } catch (error) {
    return { ok: false, message: describeError(error) };
  }
  if (read.error !== undefined) {
    return { ok: false, message: read.error };
  }
  const parsed = parseEvent(read.fields, read.body);
  return parsed.ok ? { ok: true, event: parsed.record } : { ok: false, message: parsed.errors.join('; ') };
}

// region | Helpers

/** Projects an observation onto the fields that the clusterer reads. */
function toEntry(event: KbObservation): InventoryEntry {
  const skill = readExtraString(event, 'skill');
  const repo = readExtraString(event, 'repo');
  return {
    id: event.id,
    summary: event.title,
    ...(skill !== undefined && { skill }),
    ...(repo !== undefined && { repo }),
    capturedAt: event.createdAt,
    ...(event.impact !== undefined && { impact: event.impact }),
    excerpt: buildExcerpt(event.body),
  };
}

/** Returns a string field from the event's undeclared frontmatter, or `undefined` when it is absent or not a string. */
function readExtraString(event: KbObservation, key: string): string | undefined {
  const value = event.extra[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

// endregion | Helpers

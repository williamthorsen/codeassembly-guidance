import { basename } from 'node:path';

import type { ParsedNote } from '@williamthorsen/kb/frontmatter';
import { isEventImpact } from '@williamthorsen/kb/records';
import type { KbObservation } from '@williamthorsen/kb/store';

import type { RawHit, SearchHit } from '../kb-search/types.ts';
import { extractString, readStringList } from '../kb-shared/note-helpers.ts';
import type { EventCandidate } from './types.ts';

/** A search hit that the event projection accepts: an observation record, or an unlisted legacy note. */
export type EventSearchHit = Extract<SearchHit, { kind: 'observation' | 'unlisted' }>;

/** Projects the shared search primitive's observation and unlisted hits onto the event candidate table. */
export function normalizeEvents(input: { hits: readonly EventSearchHit[] }): EventCandidate[] {
  const candidates = input.hits.map((searchHit) =>
    searchHit.kind === 'observation'
      ? toObservationCandidate(searchHit.hit, searchHit.record)
      : toNoteCandidate(searchHit.hit, searchHit.note),
  );
  stampOccurrences(candidates);
  return candidates;
}

// region | Helpers

/** Projects an unlisted event note onto a candidate, reading its recurrence signals and impact from frontmatter. */
function toNoteCandidate(hit: RawHit, note: ParsedNote): EventCandidate {
  const extra = note.frontmatter?.extra;

  const repo = extractString(extra, 'repo');
  const addressedBy = readStringList(extra, 'addressed-by');
  const rawImpact = extra?.['impact'];
  const impact = isEventImpact(rawImpact) ? rawImpact : undefined;

  const candidate: EventCandidate = {
    path: hit.path,
    summary: extractString(extra, 'summary') ?? basename(hit.path),
    capturedAt: extractString(extra, 'captured-at'),
    occurrences: 1,
    tags: note.frontmatter?.tags ?? [],
    snippet: hit.snippet,
    kbName: hit.kbName,
    ...(repo !== null && { repo }),
    ...(addressedBy.length > 0 && { addressedBy }),
    ...(impact !== undefined && { impact }),
  };
  if (note.frontmatter === null) {
    candidate.diagnostic = 'frontmatter missing or malformed; degraded to a low-signal candidate';
  }
  return candidate;
}

/** Projects an observation record onto a candidate. */
function toObservationCandidate(hit: RawHit, record: KbObservation): EventCandidate {
  const repo = extractString(record.extra, 'repo');
  return {
    path: hit.path,
    summary: record.title,
    capturedAt: record.createdAt,
    occurrences: 1,
    tags: record.tags,
    snippet: hit.snippet,
    kbName: hit.kbName,
    ...(repo !== null && { repo }),
    ...(record.addressedBy.length > 0 && { addressedBy: record.addressedBy }),
    ...(record.impact !== undefined && { impact: record.impact }),
  };
}

/**
 * Stamps each candidate with the size of its `repo` recurrence group. The group key collapses a missing `repo` to an
 * empty string so that events lacking that signal still group together consistently.
 */
function stampOccurrences(candidates: EventCandidate[]): void {
  const groupSizes = new Map<string, number>();
  for (const candidate of candidates) {
    const key = candidate.repo ?? '';
    groupSizes.set(key, (groupSizes.get(key) ?? 0) + 1);
  }
  for (const candidate of candidates) {
    candidate.occurrences = groupSizes.get(candidate.repo ?? '') ?? 1;
  }
}

// endregion | Helpers

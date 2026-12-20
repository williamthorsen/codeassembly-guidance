/** The resolution of the reviewer's dispositions against the queue: each row's final disposition and severity. */
import { resolveAttestations, type ResolvedReview } from './attestation.ts';
import { CommandError } from './command-error.ts';
import { severityOf } from './input-schemas.ts';
import { findHeadlineSeverity } from './locations.ts';
import type { MergedItem } from './merge-schemas.ts';
import { checkEntries } from './queue.ts';
import type { QueueEntry } from './queue-input-schemas.ts';
import type { QueueFile, QueueRow, ScoredSeverity } from './queue-schemas.ts';
import { SEVERITY_RANK } from './report.ts';
import type { Dispositions } from './report-input-schemas.ts';
import type { ResolvedDisposition } from './run-record-schemas.ts';

/**
 * Resolves the reviewer's dispositions and attestations against the queue. An entry for an unknown row or of the wrong
 * kind, and an attestation that names neither a sensitive-code row nor a file of one, are `invalid-input`; a row other
 * than a sensitive-code row without an entry is `undisposed-items`, listing the rows. A sensitive file that no
 * attestation names is unread. An entry from an earlier helper for a sensitive-code row attests all of its files when
 * `confirmed`, and none when `rejected`. A consolidated finding takes no severity, and each finding that absorbs it
 * takes its headline lens severity when that severity's level is above the absorber's own.
 */
export function resolveDispositions(queue: QueueFile, dispositions: Dispositions): ResolvedReview {
  checkEntries(dispositions.items, queue.rows, 'dispositions.json');
  const entryOf = new Map(dispositions.items.map((entry) => [entry.row, entry]));
  const undisposed = queue.rows
    .filter((row) => row.type !== 'sensitive-code' && row.type !== 'follow-up' && !entryOf.has(row.id))
    .map((row) => row.id);
  if (undisposed.length > 0) {
    throw new CommandError('undisposed-items', `${undisposed.length} queue rows lack a disposition`, {
      rows: undisposed,
    });
  }
  const resolved: ResolvedDisposition[] = [];
  for (const row of queue.rows) {
    const entry = entryOf.get(row.id);
    if (entry === undefined || row.type === 'sensitive-code' || row.type === 'follow-up') continue;
    resolved.push({
      row: row.id,
      type: row.type,
      disposition: entry.disposition,
      severity: resolveSeverity(row, entry),
      ...(entry.into !== undefined && { into: entry.into }),
      reason: entry.reason,
      reviewer: entry.reviewer ?? dispositions.reviewer,
      acceptedRecommendation: row.recommendation === null ? null : isSameEntry(entry, row.recommendation),
    });
  }
  return {
    dispositions: raiseAbsorbers(queue, resolved),
    attestations: resolveAttestations(queue, dispositions, entryOf),
  };
}

// region | Helpers

/** Returns whether a recommendation and a disposition agree, with the same changed severity or consolidated rows. */
function isSameEntry(entry: QueueEntry, recommendation: Omit<QueueEntry, 'row'>): boolean {
  if (entry.disposition !== recommendation.disposition) return false;
  if (entry.disposition === 'consolidated') {
    return (entry.into ?? []).toSorted().join(',') === (recommendation.into ?? []).toSorted().join(',');
  }
  if (entry.disposition !== 'changed') return true;
  return (
    entry.likelihood === recommendation.likelihood &&
    entry.impact === recommendation.impact &&
    (entry.condition ?? null) === (recommendation.condition ?? null)
  );
}

/**
 * Raises each absorbing finding's severity to the headline lens severity of the findings consolidated into it, when the
 * highest of those is at a level above the absorber's own.
 */
function raiseAbsorbers(queue: QueueFile, resolved: readonly ResolvedDisposition[]): ResolvedDisposition[] {
  const rowOf = new Map(queue.rows.map((row) => [row.id, row]));
  const absorbedBy = new Map<string, ScoredSeverity[]>();
  for (const disposition of resolved) {
    const row = rowOf.get(disposition.row);
    if (disposition.disposition !== 'consolidated' || row?.type !== 'finding') continue;
    const headline = readHeadlineSeverity(row.item);
    if (headline === null) continue;
    const targets = disposition.into ?? [];
    for (const target of targets) absorbedBy.set(target, [...(absorbedBy.get(target) ?? []), headline]);
  }
  return resolved.map((disposition) => {
    const highest = findHeadlineSeverity(absorbedBy.get(disposition.row) ?? []);
    const own = disposition.severity;
    if (highest === undefined || own === null) return disposition;
    return SEVERITY_RANK[highest.severity] < SEVERITY_RANK[own.severity]
      ? { ...disposition, severity: highest }
      : disposition;
  });
}

/** Returns a merged item's headline lens severity, or null when it has none. */
function readHeadlineSeverity(item: MergedItem): ScoredSeverity | null {
  const headline = findHeadlineSeverity(item.severities);
  if (headline === undefined) return null;
  const { likelihood, impact, severity, condition } = headline;
  return { likelihood, impact, severity, condition };
}

/** Returns a finding row's final severity: its headline lens severity when confirmed, the new one when changed. */
function resolveSeverity(row: QueueRow, entry: QueueEntry): ScoredSeverity | null {
  if (row.type !== 'finding' || entry.disposition === 'rejected' || entry.disposition === 'consolidated') return null;
  if (entry.disposition === 'confirmed') return readHeadlineSeverity(row.item);
  const { likelihood, impact } = entry;
  if (likelihood === undefined || impact === undefined) return null;
  return { likelihood, impact, severity: severityOf(likelihood, impact), condition: entry.condition ?? null };
}

// endregion | Helpers

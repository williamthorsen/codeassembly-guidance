/** Selects the conversations of a population: all of them, or a sample in proportion per calendar month. */
import { createHash } from 'node:crypto';

import type { Preparation } from './conversation-schemas.ts';

/** A conversation of the population: its export ID and its start, in epoch seconds. */
export interface PopulationEntry {
  exportId: string;
  createdAt: number;
}

export interface ConversationSample {
  selected: Set<string>;
  method: Preparation['sample']['method'];
  months: Preparation['sample']['months'];
}

/**
 * Returns the whole population when it does not exceed `size`. Otherwise allocates `size` among the UTC calendar
 * months of the conversations' starts by largest remainder, the earlier month winning a tie, and selects within each
 * month the conversations with the lowest SHA-256 of `{seed}:{export ID}`.
 */
export function sampleConversations(
  entries: readonly PopulationEntry[],
  size: number,
  seed: string,
): ConversationSample {
  const byMonth = new Map<string, PopulationEntry[]>();
  for (const entry of entries) {
    const month = new Date(entry.createdAt * 1000).toISOString().slice(0, 7);
    const members = byMonth.get(month);
    if (members === undefined) byMonth.set(month, [entry]);
    else members.push(entry);
  }
  const months = byMonth.keys().toArray().toSorted();
  if (entries.length <= size) {
    return {
      selected: new Set(entries.map((entry) => entry.exportId)),
      method: 'whole',
      months: months.map((month) => {
        const population = byMonth.get(month)?.length ?? 0;
        return { month, population, selected: population };
      }),
    };
  }
  const quotas = allocateByLargestRemainder(
    months.map((month) => byMonth.get(month)?.length ?? 0),
    size,
  );
  const selected = new Set<string>();
  const summary = months.map((month, index) => {
    const members = byMonth.get(month) ?? [];
    const quota = quotas[index] ?? 0;
    const ranked = members
      .map((entry) => ({ exportId: entry.exportId, rank: hashEntry(seed, entry.exportId) }))
      .toSorted((a, b) => a.rank.localeCompare(b.rank));
    for (const { exportId } of ranked.slice(0, quota)) selected.add(exportId);
    return { month, population: members.length, selected: quota };
  });
  return { selected, method: 'stratified-by-month', months: summary };
}

// region | Helpers

/** Returns integer shares of `size` in proportion to the counts, the remainder going to the largest fractions first. */
function allocateByLargestRemainder(counts: readonly number[], size: number): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const exact = counts.map((count) => (count * size) / total);
  const shares = exact.map((value) => Math.floor(value));
  const left = size - shares.reduce((sum, share) => sum + share, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .toSorted((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order.slice(0, left)) shares[index] = (shares[index] ?? 0) + 1;
  return shares;
}

/** Returns the hex SHA-256 of `{seed}:{export ID}`, which ranks a conversation within its month. */
function hashEntry(seed: string, exportId: string): string {
  return createHash('sha256').update(`${seed}:${exportId}`).digest('hex');
}

// endregion | Helpers

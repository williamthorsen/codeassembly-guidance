import { describe, expect, it } from 'vitest';

import { type PopulationEntry, sampleConversations } from '../sample-conversations.ts';
import { toEpoch } from '../test-utils/intercom-fixture.ts';

describe(sampleConversations, () => {
  it('returns a population at or below the size whole', () => {
    const entries = buildPopulation({ '2026-01': 3, '2026-02': 2 });

    const sample = sampleConversations(entries, 5, '1');

    expect(sample.method).toBe('whole');
    expect(sample.selected.size).toBe(5);
    expect(sample.months).toEqual([
      { month: '2026-01', population: 3, selected: 3 },
      { month: '2026-02', population: 2, selected: 2 },
    ]);
  });

  it('samples a larger population to exactly the size, each month within one of its proportion', () => {
    const entries = buildPopulation({ '2026-01': 50, '2026-02': 30, '2026-03': 20, '2026-04': 1 });

    const sample = sampleConversations(entries, 10, '1');

    expect(sample.method).toBe('stratified-by-month');
    expect(sample.selected.size).toBe(10);
    for (const { population, selected } of sample.months) {
      expect(Math.abs(selected - (population * 10) / 101)).toBeLessThan(1);
    }
    expect(sample.months.map(({ selected }) => selected)).toEqual([5, 3, 2, 0]);
  });

  it('gives a tied remainder to the earlier month', () => {
    const sample = sampleConversations(buildPopulation({ '2026-01': 1, '2026-02': 1 }), 1, '1');

    expect(sample.months.map(({ selected }) => selected)).toEqual([1, 0]);
  });

  it('selects the same conversations for the same seed, and others for another seed', () => {
    const entries = buildPopulation({ '2026-01': 40, '2026-02': 40 });

    const first = [...sampleConversations(entries, 10, '1').selected];
    const again = [...sampleConversations(entries.toReversed(), 10, '1').selected];
    const other = [...sampleConversations(entries, 10, 'other').selected];

    expect(again.toSorted()).toEqual(first.toSorted());
    expect(other.toSorted()).not.toEqual(first.toSorted());
  });
});

// region | Helpers

/** Returns a population with the given number of conversations starting in each month. */
function buildPopulation(counts: Record<string, number>): PopulationEntry[] {
  return Object.entries(counts).flatMap(([month, count]) =>
    Array.from({ length: count }, (_, index) => ({
      exportId: `${month}-${index}`,
      createdAt: toEpoch(`${month}-01T12:00:00Z`),
    })),
  );
}

// endregion | Helpers

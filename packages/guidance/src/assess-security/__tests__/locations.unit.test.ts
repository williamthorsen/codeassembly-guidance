import { describe, expect, it } from 'vitest';

import type { Score, Severity } from '../input-schemas.ts';
import { findHeadlineSeverity, listLocations } from '../locations.ts';
import { MatchFileSchema, MergedItemSchema } from '../merge-schemas.ts';
import { ObservationEvidenceSchema } from '../observation-evidence.ts';

describe('listLocations', () => {
  it('returns the recorded locations', () => {
    const locations = [
      { file: 'src/a.ts', startLine: 3, endLine: null, sources: ['r/F1'] },
      { file: 'src/b.ts', startLine: 9, endLine: 12, sources: ['r/F2'] },
    ];

    expect(listLocations({ file: 'src/a.ts', startLine: 3, endLine: null, locations })).toStrictEqual(locations);
  });

  it('reads a holder without locations as its primary location with every source', () => {
    const holder = { file: 'src/a.ts', startLine: 3, endLine: 5, sources: ['r/F1', 's/F2'] };

    expect(listLocations(holder)).toStrictEqual([
      { file: 'src/a.ts', startLine: 3, endLine: 5, sources: ['r/F1', 's/F2'] },
    ]);
  });
});

describe('findHeadlineSeverity', () => {
  it('picks the highest severity', () => {
    const low = { severity: 'low', likelihood: 1, impact: 1 } as const;
    const high = { severity: 'high', likelihood: 2, impact: 3 } as const;

    expect(findHeadlineSeverity([low, high])).toBe(high);
  });

  it('breaks a tie by the higher likelihood, then the higher impact', () => {
    const likelier = { severity: 'high', likelihood: 3, impact: 2 } as const;
    const harsher = { severity: 'high', likelihood: 2, impact: 3 } as const;

    expect(findHeadlineSeverity([harsher, likelier])).toBe(likelier);
  });

  it('returns undefined for no severities', () => {
    const none: Array<{ severity: Severity; likelihood: Score; impact: Score }> = [];

    expect(findHeadlineSeverity(none)).toBeUndefined();
  });
});

describe('location schemas', () => {
  it('reads a merged item with and without locations', () => {
    expect(MergedItemSchema.safeParse(ITEM).success).toBe(true);
    expect(MergedItemSchema.safeParse({ ...ITEM, locations: [PRIMARY, SECOND] }).success).toBe(true);
  });

  it('refuses a merged item whose locations start elsewhere than its primary location', () => {
    expect(MergedItemSchema.safeParse({ ...ITEM, locations: [SECOND, PRIMARY] }).success).toBe(false);
  });

  it('reads an observation with and without locations, and refuses one that starts elsewhere', () => {
    expect(ObservationEvidenceSchema.safeParse(OBSERVATION).success).toBe(true);
    expect(ObservationEvidenceSchema.safeParse({ ...OBSERVATION, locations: [PRIMARY, SECOND] }).success).toBe(true);
    expect(ObservationEvidenceSchema.safeParse({ ...OBSERVATION, locations: [SECOND] }).success).toBe(false);
  });

  it('reads a carried entry with positions, and refuses one that starts elsewhere', () => {
    const position = { file: 'src/b.ts', startLine: 9, endLine: 12 };
    const withPositions = { ...CARRIED, locations: [{ file: 'src/a.ts', startLine: 3, endLine: null }, position] };

    expect(MatchFileSchema.safeParse(buildMatchFile(CARRIED)).success).toBe(true);
    expect(MatchFileSchema.safeParse(buildMatchFile(withPositions)).success).toBe(true);
    expect(MatchFileSchema.safeParse(buildMatchFile({ ...CARRIED, locations: [position] })).success).toBe(false);
  });
});

const PRIMARY = { file: 'src/a.ts', startLine: 3, endLine: null, sources: ['r/F1'] };
const SECOND = { file: 'src/b.ts', startLine: 9, endLine: 12, sources: ['r/F2'] };

const ITEM = {
  id: 'M01',
  label: 'A01',
  labels: ['A01'],
  sources: ['r/F1', 'r/F2'],
  severities: [{ likelihood: 2, impact: 2, severity: 'medium', condition: null, sources: ['r/F1', 'r/F2'] }],
  file: 'src/a.ts',
  startLine: 3,
  endLine: null,
  flaw: 'The route skips the ownership check.',
  confidence: 'high',
  seenInPassing: false,
};

const OBSERVATION = {
  observation: 'O01',
  label: 'A01',
  entry: 'A01',
  file: 'src/a.ts',
  startLine: 3,
  endLine: null,
  flaw: 'The route skips the ownership check.',
  attackPath: 'An attacker requests another user’s record.',
  fix: 'Check ownership.',
  references: [],
  sources: ['r/F1', 'r/F2'],
  carriedFrom: null,
};

const CARRIED = {
  finding: 'M04',
  label: 'A01',
  lens: 'lenses/owasp.md',
  entry: 'A01',
  file: 'src/a.ts',
  startLine: 3,
  endLine: null,
  flaw: 'The route skips the ownership check.',
  attackPath: 'An attacker requests another user’s record.',
  fix: 'Check ownership.',
  likelihood: 2,
  impact: 2,
  condition: null,
  reason: 'No lens reported it again.',
};

// region | Helpers

/** Builds a match file whose only entry carries the given finding. */
function buildMatchFile(carried: Record<string, unknown>): Record<string, unknown> {
  return { links: [], carried: [carried], outside: [] };
}

// endregion | Helpers

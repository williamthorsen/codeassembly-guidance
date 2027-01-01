import { describe, expect, it } from 'vitest';

import { AssessmentRunSchema, normalizeTime } from '../schema.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';

describe('AssessmentRunSchema', () => {
  it('accepts a complete record', () => {
    expect(AssessmentRunSchema.safeParse(buildRunRecord()).success).toBe(true);
  });

  it('accepts a record with a target in place of a commit', () => {
    const { commit: _omitted, ...record } = buildRunRecord({ target: 'https://example.com' });
    expect(AssessmentRunSchema.safeParse(record).success).toBe(true);
  });

  it('refuses a record with neither a commit nor a target', () => {
    const { commit: _omitted, ...record } = buildRunRecord();
    expect(listIssuePaths(record)).toEqual(['commit']);
  });

  it.each(['/abs/path', './packages/a', 'packages/a/', 'packages/../a', 'packages/*', '', 'a//b'])(
    'refuses the scope %j',
    (scope) => {
      expect(listIssuePaths(buildRunRecord({ scope }))).toEqual(['scope']);
    },
  );

  it.each(['.', 'packages/guidance', 'src'])('accepts the scope %j', (scope) => {
    expect(AssessmentRunSchema.safeParse(buildRunRecord({ scope })).success).toBe(true);
  });

  it('refuses a time that is not UTC at second precision', () => {
    expect(listIssuePaths(buildRunRecord({ time: '2027-01-01T15:26:27.123Z' }))).toEqual(['time']);
    expect(listIssuePaths(buildRunRecord({ time: '2027-02-30T00:00:00Z' }))).toEqual(['time']);
  });

  it('refuses an accepted count above the findings count', () => {
    expect(listIssuePaths(buildRunRecord({ outcome: { findings: 2, accepted: 3 } }))).toEqual(['outcome.accepted']);
  });

  it('refuses a repository that is not `owner/name` and a kind that is not kebab-case', () => {
    expect(listIssuePaths(buildRunRecord({ repository: 'name', kind: 'Code_Health' }))).toEqual(['kind', 'repository']);
  });
});

describe(normalizeTime, () => {
  it('converts an offset to UTC and drops fractions of a second', () => {
    expect(normalizeTime('2027-01-01T10:26:27.900-05:00')).toBe('2027-01-01T15:26:27Z');
  });

  it('returns undefined for a value without an offset or one that is not a date', () => {
    expect(normalizeTime('2027-01-01T15:26:27')).toBeUndefined();
    expect(normalizeTime('not-a-dateZ')).toBeUndefined();
  });
});

// region | Helpers

/** Returns the sorted dotted paths of the issues that the schema reports for `record`. */
function listIssuePaths(record: unknown): string[] {
  const result = AssessmentRunSchema.safeParse(record);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.')).toSorted();
}

// endregion | Helpers

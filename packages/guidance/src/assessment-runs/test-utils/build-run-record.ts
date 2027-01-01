import { type AssessmentRun, RECORD_SCHEMA_VERSION } from '../schema.ts';

/** Builds a valid code-health record, with `overrides` replacing its fields. */
export function buildRunRecord(overrides: Partial<AssessmentRun> = {}): AssessmentRun {
  return {
    schemaVersion: RECORD_SCHEMA_VERSION,
    kind: 'code-health',
    repository: 'owner/repo',
    scope: 'packages/guidance',
    time: '2027-01-01T15:26:27Z',
    commit: 'a'.repeat(40),
    rulebooks: [{ slug: 'testing-conventions', version: '3' }],
    ticket: 'https://github.com/owner/repo/issues/1',
    findings: '~/ai-artifacts/projects/repo/tickets/1/findings.md',
    outcome: { findings: 4 },
    ...overrides,
  };
}

import type { ReportFinding } from '../report-finding.ts';
import type { FindingFollowUp } from '../report-retest.ts';

/** Builds the follow-up of an open finding of a retest, unless the overrides say otherwise. */
export function buildFollowUp(overrides: Partial<FindingFollowUp> = {}): FindingFollowUp {
  return {
    status: 'open',
    regressed: false,
    earlierSeverity: null,
    reason: null,
    origin: {
      commit: 'a'.repeat(40),
      file: 'app/accounts/route.ts',
      startLine: 10,
      endLine: 12,
      locations: [{ file: 'app/accounts/route.ts', startLine: 10, endLine: 12 }],
    },
    observedByLens: true,
    acceptance: null,
    ...overrides,
  };
}

/** Builds a medium report finding, M01, with an approved text that names a CWE, unless the overrides say otherwise. */
export function buildReportFinding(overrides: Partial<ReportFinding> = {}): ReportFinding {
  return {
    id: 'M01',
    label: 'OWASP Top 10',
    entry: 'A01',
    entryName: 'Broken Access Control',
    severity: 'medium',
    likelihood: 2,
    impact: 2,
    condition: null,
    file: 'app/accounts/route.ts',
    startLine: 10,
    endLine: 12,
    locations: [{ file: 'app/accounts/route.ts', startLine: 10, endLine: 12, sources: ['lens-a/F01'] }],
    flaw: 'The lens says the handler skips the owner check.',
    disposition: 'confirmed',
    sources: [{ reference: 'lens-a/F01', attackPath: 'Lens attack path.', fix: 'Lens fix.' }],
    closedTraces: [],
    references: ['CWE-639'],
    questions: [],
    followUp: null,
    text: {
      title: 'Any user can read another user’s account',
      description: 'The account handler returns any account by its ID.',
      attackPath: 'Request another account by its ID.',
      fix: 'Check that the account belongs to the caller.',
      weakness: { cwe: 'CWE-639', name: 'Authorization Bypass Through User-Controlled Key' },
    },
    addedBy: null,
    ...overrides,
  };
}

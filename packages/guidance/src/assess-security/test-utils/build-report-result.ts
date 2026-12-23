import type { ReportResult } from '../report.ts';
import type { ResolvedFinding } from '../report-retest.ts';
import { buildFollowUp, buildReportFinding } from './build-report-finding.ts';
import { buildDocumentFacts } from './build-report-notes.ts';

/** Builds a fixed finding of a retest, R01, which this run resolved, unless the overrides say otherwise. */
export function buildResolvedFinding(overrides: Partial<ResolvedFinding> = {}): ResolvedFinding {
  return {
    id: 'R01',
    label: 'OWASP Top 10',
    entry: 'A02',
    entryName: 'Security Misconfiguration',
    flaw: 'The lens says the debug route is exposed.',
    status: 'fixed',
    duplicateOf: null,
    earlierSeverity: { severity: 'high', likelihood: 3, impact: 2, condition: null },
    reason: 'The route is removed.',
    reviewer: 'Ada',
    origin: buildFollowUp().origin,
    setByThisRun: true,
    text: {
      title: 'The debug route is public',
      description: 'The debug route answers without a session.',
      attackPath: 'Request the debug route.',
      fix: 'Remove the route.',
      weakness: { cwe: 'CWE-489', name: 'Active Debug Code' },
    },
    ...overrides,
  };
}

/**
 * Builds the report of a first review at full depth under the default template: one critical finding, M03, and one
 * medium finding, M01, in one theme, with a document, unless the overrides say otherwise.
 */
export function buildReportResult(overrides: Partial<ReportResult> = {}): ReportResult {
  const findings = [
    buildReportFinding({
      id: 'M03',
      severity: 'critical',
      likelihood: 3,
      impact: 3,
      text: {
        title: 'Any visitor can reset any password',
        description: 'The reset handler accepts any account ID.',
        attackPath: 'Post a reset for another account.',
        fix: 'Bind the reset token to the account.',
        weakness: { cwe: 'CWE-640', name: 'Weak Password Recovery Mechanism for Forgotten Password' },
      },
    }),
    buildReportFinding(),
  ];
  return {
    commit: 'b'.repeat(40),
    briefVersion: 28,
    purpose: 'review',
    deliverable: true,
    readingDepth: { depth: 'full', reason: null },
    template: { file: 'default.md', variant: 'default' },
    summary: { overallRisk: 'critical', text: 'The review found one critical flaw in account access.' },
    document: buildDocumentFacts(),
    findings,
    resolved: [],
    questions: [],
    ratingRule: null,
    themes: [
      {
        id: 'T01',
        rootCause: 'Handlers trust the account ID in the request',
        findings: ['M03', 'M01'],
        fix: 'Check ownership in one shared guard',
        severity: 'critical',
      },
    ],
    limitations: { tools: [], other: [], clientQuestions: [] },
    scope: {
      scope: ['app'],
      exclude: ['app/vendor'],
      lenses: [{ standard: 'OWASP Top 10', edition: '2025', label: 'OWASP Top 10', categories: null, passing: [] }],
      tools: [{ name: 'semgrep', version: '1.90.0', status: 'ran' }],
    },
    recommendations: { first: ['Bind the reset token to the account.'], furtherWork: ['Review the build scripts.'] },
    sections: [],
    omittedBlocks: [],
    matrix: {
      '1x1': [],
      '1x2': [],
      '1x3': [],
      '2x1': [],
      '2x2': ['M01'],
      '2x3': [],
      '3x1': [],
      '3x2': [],
      '3x3': ['M03'],
    },
    coverage: { counts: { readableFiles: 40, filesRead: 40 }, complete: true, groups: [] },
    sensitive: [],
    others: [],
    ...overrides,
  };
}

import type { DocumentFacts, ReportNotes } from '../report-input-schemas.ts';

/** Builds the one theme that lists each of the final findings, for notes in a run begun under brief 27. */
export function buildCoveringThemes(findings: readonly string[]): NonNullable<ReportNotes['themes']> {
  return [{ id: 'T01', rootCause: 'Input reaches the code unchecked.', findings: [...findings], fix: 'Check it.' }];
}

/** Builds the facts of a deliverable's cover, with one row of document control, with any field replaced. */
export function buildDocumentFacts(overrides: Partial<DocumentFacts> = {}): DocumentFacts {
  return {
    client: 'Acme Ltd',
    system: 'Accounts service',
    classification: 'Confidential',
    preparedBy: 'Ada Lovelace',
    date: '2026-03-03',
    version: '1.0',
    history: [{ version: '1.0', date: '2026-03-03', author: 'Ada Lovelace', change: 'First issue.' }],
    ...overrides,
  };
}

/** Builds valid report notes without open questions, limitations, or sections, with any field replaced. */
export function buildReportNotes(overrides: Partial<ReportNotes> = {}): ReportNotes {
  return {
    summary: { overallRisk: 'high', text: 'The review found one critical flaw in account access.' },
    questions: [],
    ratingRule: null,
    limitations: { tools: [], other: [] },
    recommendations: { first: ['Check account ownership in the handler.'], furtherWork: ['Read the build scripts.'] },
    sections: [],
    ...overrides,
  };
}

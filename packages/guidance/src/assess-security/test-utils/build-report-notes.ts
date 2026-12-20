import type { ReportNotes } from '../report-input-schemas.ts';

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

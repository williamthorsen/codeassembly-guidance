import type { ReportNotes } from '../report-notes-schemas.ts';

/**
 * Returns complete report notes that give each of `findings` a caveat and cite the first of them in every ID list.
 */
export function buildReportNotes(findings: readonly string[], overrides: Partial<ReportNotes> = {}): ReportNotes {
  const cited = findings.slice(0, 1);
  return {
    executiveSummary: 'Annual plans retain better.',
    researchQuestions: [
      { question: 'Why do customers leave?', answer: 'Monthly customers leave sooner.', findings: cited },
      { question: 'Which feature keeps customers?', answer: 'The data could not answer this.', findings: [] },
    ],
    caveats: findings.map((finding, index) => ({
      finding,
      caveat: index === 0 ? 'The window covers one season.' : null,
    })),
    terms: [{ term: 'live customers', definition: 'Accounts with an active subscription.', findings: cited }],
    studyLimitations: ['The data covers six months.'],
    recommendations: [
      { recommendation: 'Offer an annual plan at signup.', findings: cited },
      { recommendation: 'Ask for 12 months of data.', findings: [] },
    ],
    openQuestions: [
      { question: 'Which price did churned customers pay?', addressee: 'source', findings: cited },
      { question: 'Does a trial count as a customer?', addressee: 'product-owner', findings: [] },
    ],
    sections: {},
    ...overrides,
  };
}

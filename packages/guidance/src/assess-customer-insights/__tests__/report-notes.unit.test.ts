import { describe, expect, it } from 'vitest';

import { checkReportNotes } from '../report-notes.ts';
import type { ReportNotes } from '../report-notes-schemas.ts';
import type { RankedFinding } from '../review.ts';
import { buildReportNotes } from '../test-utils/report-notes.ts';
import { buildFinding, UNTESTED_SECOND_SOURCE } from '../test-utils/run-fixture.ts';

const FINDINGS = {
  ranked: [buildRanked('RC-F01', ['RC-F01', 'RC-F04']), buildRanked('MP-F01')],
  rejected: [buildRanked('SG-F02', ['SG-F02'], 'rejected')],
};

/** Changes that make complete notes name a finding that is not confirmed or changed, each labeled by its field. */
const UNKNOWN_REFERENCES: Array<[string, (notes: ReportNotes) => ReportNotes]> = [
  [
    'a research question',
    (notes) => ({ ...notes, researchQuestions: [{ question: 'Why?', answer: 'Price.', findings: ['RC-F09'] }] }),
  ],
  ['a caveat', (notes) => ({ ...notes, caveats: [...notes.caveats, { finding: 'SG-F02', caveat: null }] })],
  ['a term', (notes) => ({ ...notes, terms: [{ term: 'churn', definition: 'Leaving.', findings: ['SG-F02'] }] })],
  ['a recommendation', (notes) => ({ ...notes, recommendations: [{ recommendation: 'Wait.', findings: ['RC-F04'] }] })],
  [
    'an open question',
    (notes) => ({ ...notes, openQuestions: [{ question: 'Who?', addressee: 'source', findings: ['RC-F09'] }] }),
  ],
];

describe(checkReportNotes, () => {
  it('accepts notes whose every reference and caveat matches a confirmed or changed finding', () => {
    expect(() => checkReportNotes(buildReportNotes(['RC-F01', 'MP-F01']), FINDINGS)).not.toThrow();
  });

  it.each(UNKNOWN_REFERENCES)('refuses a finding in %s that is not confirmed or changed', (_label, mutate) => {
    expect(() => checkReportNotes(mutate(buildReportNotes(['RC-F01', 'MP-F01'])), FINDINGS)).toThrow(
      expect.objectContaining({ code: 'unknown-finding' }),
    );
  });

  it('refuses notes without a caveat entry for a confirmed or changed finding', () => {
    expect(() => checkReportNotes(buildReportNotes(['RC-F01']), FINDINGS)).toThrow(
      expect.objectContaining({ code: 'missing-caveat', message: expect.stringContaining('MP-F01') }),
    );
  });

  it.each<[string, Partial<ReportNotes>]>([
    ['a ranked finding in the summary', { executiveSummary: 'Annual plans retain better (RC-F01).' }],
    ['a rejected finding in a limitation', { studyLimitations: ['SG-F02-based figures were dropped.'] }],
    ['a joined lens finding in a template section', { sections: { method: 'See RC-F04.' } }],
    [
      'a finding in a research question',
      { researchQuestions: [{ question: 'Is MP-F01 true?', answer: 'Yes.', findings: [] }] },
    ],
  ])('refuses %s', (_label, overrides) => {
    expect(() => checkReportNotes(buildReportNotes(['RC-F01', 'MP-F01'], overrides), FINDINGS)).toThrow(
      expect.objectContaining({ code: 'finding-id-in-text' }),
    );
  });

  it('accepts a longer token that embeds a finding ID', () => {
    const notes = buildReportNotes(['RC-F01', 'MP-F01'], { executiveSummary: 'ARC-F01 and RC-F010 are not IDs.' });

    expect(() => checkReportNotes(notes, FINDINGS)).not.toThrow();
  });

  it('reports a reference before a missing caveat, and a missing caveat before an ID in text', () => {
    const notes = buildReportNotes(['RC-F01'], {
      executiveSummary: 'See RC-F01.',
      terms: [{ term: 'churn', definition: 'Leaving.', findings: ['RC-F09'] }],
    });

    expect(() => checkReportNotes(notes, FINDINGS)).toThrow(expect.objectContaining({ code: 'unknown-finding' }));
    expect(() => checkReportNotes({ ...notes, terms: [] }, FINDINGS)).toThrow(
      expect.objectContaining({ code: 'missing-caveat' }),
    );
  });
});

// region | Helpers

/** Returns a disposed finding with the given merged sources. */
function buildRanked(
  id: string,
  sources: string[] = [id],
  disposition: 'confirmed' | 'rejected' = 'confirmed',
): RankedFinding {
  const finding = { ...buildFinding({ id }), sources };
  return {
    finding,
    refutation: {
      finding: id,
      tests: [],
      verdict: 'upheld',
      strength: 'moderate',
      argument: 'Holds.',
      secondSource: UNTESTED_SECOND_SOURCE,
    },
    recommendation: undefined,
    disposition: { finding: id, disposition, reason: 'Checked.', asRecommended: true },
    excerpts: [],
    excerptsReviewed: false,
    claim: finding.claim,
    meaning: finding.meaning,
    strength: finding.strength,
    impact: finding.impact.level,
    priority: 6,
  };
}

// endregion | Helpers

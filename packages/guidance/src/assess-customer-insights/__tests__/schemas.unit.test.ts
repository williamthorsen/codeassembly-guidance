import { describe, expect, it } from 'vitest';

import { DispositionsSchema, LensFindingsSchema, RecommendationsSchema } from '../schemas.ts';
import { buildFinding, buildThemeEvidence, WINDOW } from '../test-utils/run-fixture.ts';

describe('LensFindingsSchema', () => {
  it('refuses a finding whose ID has the entry format, stating the finding format', () => {
    const result = LensFindingsSchema.safeParse({
      lens: 'Retention and churn',
      findings: [buildFinding({ id: 'RC03' })],
    });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['findings', 0, 'id'], message: 'expected a finding ID such as RC-F03' }),
    ]);
  });

  it('accepts a finding that cites a theme with an excerpt and counts conversations', () => {
    const finding = buildFinding({
      id: 'PN-F01',
      metric: { name: 'invoice errors', counts: 'conversations', window: WINDOW, value: '12 of 48' },
      evidence: [buildThemeEvidence()],
    });

    expect(LensFindingsSchema.safeParse({ lens: 'Problems and needs', findings: [finding] }).success).toBe(true);
  });

  it('refuses theme evidence without an excerpt', () => {
    const finding = buildFinding({ evidence: [buildThemeEvidence({ excerpts: [] })] });

    const result = LensFindingsSchema.safeParse({ lens: 'Problems and needs', findings: [finding] });

    expect(result.error?.issues[0]?.path).toEqual(['findings', 0, 'evidence', 0, 'excerpts']);
  });

  it('refuses theme evidence that quotes one conversation twice', () => {
    const excerpt = { conversation: 'C0001', text: 'shows the wrong total' };
    const finding = buildFinding({ evidence: [buildThemeEvidence({ excerpts: [excerpt, excerpt] })] });

    expect(LensFindingsSchema.safeParse({ lens: 'Problems and needs', findings: [finding] }).success).toBe(false);
  });

  it('refuses an amount whose money is of conversations', () => {
    const metric = { name: 'mrr', counts: 'amount', currency: 'USD', of: 'conversations', window: WINDOW, value: '1' };

    const result = LensFindingsSchema.safeParse({ lens: 'Monetization', findings: [{ ...buildFinding(), metric }] });

    expect(result.success).toBe(false);
  });
});

const EXCERPT = { finding: 'PN-F01', source: 'intercom', theme: 'T01', conversation: 'C0001' };

describe('RecommendationsSchema', () => {
  it('defaults the excerpts to remove to none', () => {
    expect(RecommendationsSchema.parse({ recommendations: [] }).removeExcerpts).toEqual([]);
  });

  it('refuses an excerpt that the list names twice', () => {
    const result = RecommendationsSchema.safeParse({ recommendations: [], removeExcerpts: [EXCERPT, EXCERPT] });

    expect(result.error?.issues[0]?.message).toBe('an excerpt appears twice in one list');
  });
});

describe('DispositionsSchema', () => {
  it('leaves the excerpt review absent until the developer has made it', () => {
    expect(DispositionsSchema.parse({ reviewer: 'Robin', dispositions: [] }).excerptReview).toBeUndefined();
  });

  it('records the excerpts that the review removed', () => {
    const parsed = DispositionsSchema.parse({
      reviewer: 'Robin',
      dispositions: [],
      excerptReview: { removed: [EXCERPT] },
    });

    expect(parsed.excerptReview?.removed).toEqual([EXCERPT]);
  });

  it('refuses a finding without a meaning', () => {
    const { meaning: _meaning, ...finding } = buildFinding();

    const result = LensFindingsSchema.safeParse({ lens: 'Retention and churn', findings: [finding] });

    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['findings', 0, 'meaning'] })]);
  });
});

describe('RecommendationsSchema', () => {
  it('refuses a restated claim without a restated meaning', () => {
    const result = RecommendationsSchema.safeParse({
      recommendations: [
        { finding: 'RC-F01', disposition: 'changed', claim: 'Monthly customers leave sooner.', reason: 'Narrower.' },
      ],
    });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['recommendations', 0, 'meaning'], message: MEANING_ERROR }),
    ]);
  });

  it('accepts a change of the meaning alone', () => {
    const result = RecommendationsSchema.safeParse({
      recommendations: [
        { finding: 'RC-F01', disposition: 'changed', meaning: 'Of 100 customers, 38 left.', reason: 'Clearer.' },
      ],
    });

    expect(result.success).toBe(true);
  });
});

describe('DispositionsSchema', () => {
  it('refuses a restated claim without a restated meaning', () => {
    const result = DispositionsSchema.safeParse({
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'RC-F01',
          disposition: 'changed',
          claim: 'Monthly customers leave sooner.',
          reason: 'Narrower.',
          asRecommended: false,
        },
      ],
    });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['dispositions', 0, 'meaning'], message: MEANING_ERROR }),
    ]);
  });
});

const MEANING_ERROR = 'a restated claim restates its meaning';

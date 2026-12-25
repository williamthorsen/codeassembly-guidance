import { describe, expect, it } from 'vitest';

import { DispositionsSchema, LensFindingsSchema, RecommendationsSchema } from '../schemas.ts';
import { buildFinding } from '../test-utils/run-fixture.ts';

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

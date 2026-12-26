import { describe, expect, it } from 'vitest';

import { LensFindingsSchema, RefutationSchema } from '../finding-schemas.ts';
import { DispositionsSchema, RecommendationsSchema } from '../recommendation-schemas.ts';
import { AnswersSchema, InputsSchema, QuestionPlanSchema } from '../schemas.ts';
import {
  buildAnswer,
  buildFinding,
  buildInputsData,
  buildQuestion,
  buildThemeEvidence,
  PENDING_ITEM,
  RELAY_SOURCE,
  SETTLED_CONTEXT,
  WINDOW,
} from '../test-utils/run-fixture.ts';

const FILE_SOURCE = { id: 'app-dump', kind: 'file', domain: 'application', name: 'App dump', access: '~/app.pgsql' };

describe('InputsSchema', () => {
  it('accepts a pending context item that has neither a value nor an open question', () => {
    const result = InputsSchema.safeParse(buildInputsWithItem(PENDING_ITEM));

    expect(result.success).toBe(true);
  });

  it('refuses a pending context item that has a value', () => {
    const result = InputsSchema.safeParse(buildInputsWithItem({ value: 'Calendar year 2026', source: 'pending' }));

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['context', 'window'], message: 'a pending item does not have a value' }),
    ]);
  });

  it('refuses a pending context item that names an open question', () => {
    const result = InputsSchema.safeParse(
      buildInputsWithItem({ ...PENDING_ITEM, openQuestion: { source: 'billing', question: 'RC-1-01' } }),
    );

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['context', 'window'],
        message: 'an open-question item names its openQuestion, and only such an item does',
      }),
    ]);
  });

  it.each([
    ['a count of characters', 4000],
    ['null, for a source without a limit', null],
  ])('accepts a relay source whose message limit is %s', (_label, messageLimit) => {
    const result = InputsSchema.safeParse(buildInputsData({ sources: [{ ...RELAY_SOURCE, messageLimit }] }));

    expect(result.data?.sources[0]?.messageLimit).toBe(messageLimit);
  });

  it('refuses a message limit on a file source', () => {
    const result = InputsSchema.safeParse(
      buildInputsData({ sources: [RELAY_SOURCE, { ...FILE_SOURCE, messageLimit: 4000 }] }),
    );

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['sources', 1, 'messageLimit'],
        message: 'only a relay source has a message limit',
      }),
    ]);
  });

  it('reads inputs without deliverables as an empty list', () => {
    expect(InputsSchema.parse(buildInputsData()).deliverables).toEqual([]);
  });

  it('refuses two deliverables that share an ID', () => {
    const result = InputsSchema.safeParse(
      buildInputsData({
        deliverables: [
          { id: 'plan-inventory', description: 'Every plan on sale' },
          { id: 'plan-inventory', description: 'Every retired plan' },
        ],
      }),
    );

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['deliverables'], message: 'two deliverables share an ID' }),
    ]);
  });
});
describe('AnswersSchema', () => {
  it('accepts a table in one unit, with null for a cell that the source left empty', () => {
    const result = AnswersSchema.safeParse({ answers: [buildAnswer(buildQuestion(), { tables: [buildTable()] })] });

    expect(result.success).toBe(true);
  });

  it('reads an answer without tables as having none', () => {
    const { tables: _tables, ...answer } = buildAnswer(buildQuestion());

    expect(AnswersSchema.parse({ answers: [answer] }).answers[0]?.tables).toEqual([]);
  });

  it.each([
    ['a row of values that is shorter than the column labels', { values: [[40, 12], [38]] }],
    ['fewer rows of values than row labels', { values: [[40, 12]] }],
  ])('refuses a table with %s', (_case, overrides) => {
    const result = AnswersSchema.safeParse({
      answers: [buildAnswer(buildQuestion(), { tables: [buildTable(overrides)] })],
    });

    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['answers', 0, 'tables', 0, 'values'] })]);
  });

  it('refuses a table that repeats a label', () => {
    const result = AnswersSchema.safeParse({
      answers: [buildAnswer(buildQuestion(), { tables: [buildTable({ columns: ['Monthly', 'Monthly'] })] })],
    });

    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['answers', 0, 'tables', 0, 'columns'] })]);
  });

  it.each([
    ['a figure of the same answer', [buildTable({ name: 'paying' })]],
    ['another table of the same answer', [buildTable(), buildTable()]],
  ])('refuses a table that has the name of %s', (_label, tables) => {
    const result = AnswersSchema.safeParse({ answers: [buildAnswer(buildQuestion(), { tables })] });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ message: 'a table of one answer shares its name with a figure or another table' }),
    ]);
  });

  it('refuses two figures of one answer that share a name', () => {
    const answer = buildAnswer(buildQuestion());
    const result = AnswersSchema.safeParse({
      answers: [{ ...answer, figures: [...answer.figures, ...answer.figures] }],
    });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ message: 'two figures of one answer share a name' }),
    ]);
  });

  it('accepts a figure in another stated unit, and refuses a unit that is a counts value', () => {
    const parse = (unit: string) =>
      AnswersSchema.safeParse({
        answers: [buildAnswer(buildQuestion(), { figures: [{ name: 'active', value: 212, counts: 'other', unit }] })],
      });

    expect(parse('subscriptions').success).toBe(true);
    expect(parse('customers').success).toBe(false);
  });
});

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

  it('accepts evidence that cites a table, one of its rows, or one of its cells', () => {
    const cite = { source: 'billing', question: 'RC-1-01', table: 'paying-by-plan' };
    const result = LensFindingsSchema.safeParse({
      lens: 'Retention and churn',
      findings: [
        buildFinding({ evidence: [cite, { ...cite, row: '2026-01' }, { ...cite, row: '2026-01', column: 'Annual' }] }),
      ],
    });

    expect(result.success).toBe(true);
  });

  it('accepts a metric in another stated unit', () => {
    const metric = {
      name: 'active subscriptions',
      counts: 'other' as const,
      unit: 'subscriptions',
      window: { from: '2026-01-01', to: '2026-06-30' },
      value: '212',
    };

    expect(
      LensFindingsSchema.safeParse({ lens: 'Retention and churn', findings: [buildFinding({ metric })] }).success,
    ).toBe(true);
  });

  it('reads a file without untested entries as having none, and refuses an entry listed twice', () => {
    const untested = [
      { entry: 'RC02', missing: 'Paying accounts per plan and month.' },
      { entry: 'RC02', missing: 'The same figure.' },
    ];

    expect(LensFindingsSchema.parse({ lens: 'Retention and churn', findings: [] }).untested).toEqual([]);
    expect(LensFindingsSchema.safeParse({ lens: 'Retention and churn', findings: [], untested }).success).toBe(false);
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

describe('QuestionPlanSchema', () => {
  it('accepts an expected figure in another stated unit', () => {
    const question = buildQuestion({ expected: [{ name: 'active', counts: 'other', unit: 'subscriptions' }] });

    const plan = { source: 'billing', round: 1, terms: 'Aggregates only.', questions: [question], reconcile: [] };

    expect(QuestionPlanSchema.safeParse(plan).success).toBe(true);
  });
});

describe('RefutationSchema', () => {
  it('refuses an upheld verdict for a finding that a second source contradicts', () => {
    const result = RefutationSchema.safeParse(buildRefutation({ ...COMPARED, result: 'contradicts' }));

    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['refutations', 0, 'verdict'] })]);
  });

  it('accepts an upheld verdict for a finding that a second source supports', () => {
    expect(RefutationSchema.safeParse(buildRefutation(COMPARED)).success).toBe(true);
  });

  it.each([
    ['a supporting result without evidence', { ...COMPARED, evidence: [] }],
    ['a dimension outside the list', { ...COMPARED, dimension: 'region' }],
    ['a result that could not be tested and names a dimension', { ...COMPARED, result: 'cannot-test' }],
  ])('refuses %s', (_label, secondSource) => {
    expect(RefutationSchema.safeParse(buildRefutation(secondSource)).success).toBe(false);
  });
});

const COMPARED = {
  result: 'supports',
  dimension: 'plan',
  value: 'Annual',
  evidence: [{ source: 'intercom', theme: 'T01' }],
  argument: 'Annual customers report the same problem.',
};

const MEANING_ERROR = 'a restated claim restates its meaning';

// region | Helpers

/** Returns fixture inputs whose `window` item is replaced. */
function buildInputsWithItem(window: Record<string, unknown>): Record<string, unknown> {
  return buildInputsData({ context: { ...SETTLED_CONTEXT, window } });
}

/** Returns a refutation that upholds one finding with the given second-source result. */
function buildRefutation(secondSource: Record<string, unknown>): unknown {
  return {
    refutations: [
      { finding: 'RC-F01', tests: [], verdict: 'upheld', strength: 'moderate', argument: 'Holds.', secondSource },
    ],
  };
}

/** Returns a table of paying accounts by month and plan, with any overrides. */
function buildTable(overrides: { name?: string; columns?: string[]; values?: Array<Array<number | null>> } = {}) {
  return {
    name: 'paying-by-plan',
    rows: ['2026-01', '2026-02'],
    columns: ['Monthly', 'Annual'],
    values: [
      [40, 12],
      [38, null],
    ],
    counts: 'customers' as const,
    ...overrides,
  };
}

// endregion | Helpers

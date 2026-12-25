import { describe, expect, it } from 'vitest';

import { AnswersSchema, LensFindingsSchema, QuestionPlanSchema } from '../schemas.ts';
import { buildAnswer, buildFinding, buildQuestion } from '../test-utils/run-fixture.ts';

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
});

describe('QuestionPlanSchema', () => {
  it('accepts an expected figure in another stated unit', () => {
    const question = buildQuestion({ expected: [{ name: 'active', counts: 'other', unit: 'subscriptions' }] });

    expect(
      QuestionPlanSchema.safeParse({ source: 'billing', round: 1, questions: [question], reconcile: [] }).success,
    ).toBe(true);
  });
});

// region | Helpers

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

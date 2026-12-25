import { rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkAnswers, listOpenFlags } from '../check-answers.ts';
import { buildAnswer, buildQuestion, makeRunDir, writeRound } from '../test-utils/run-fixture.ts';

describe(checkAnswers, () => {
  it('does not flag an answer that states its window, definitions, filters, and units', () => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });

    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags).toEqual([]);
  });

  it('flags the question that asks the source what it records only when it is unanswered', () => {
    const runDir = makeRunDir();
    const question = buildQuestion({ id: 'SRC-1-01', lens: 'Source', entry: null, expected: [] });
    const described = buildAnswer(question, { window: null, filters: null });
    writeRound({ runDir, questions: [question], answers: [described] });
    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags).toEqual([]);

    writeRound({ runDir, questions: [question], answers: [buildAnswer(question, { status: 'unanswered' })] });
    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags.map((flag) => flag.kind)).toEqual([
      'unanswered',
    ]);
  });

  it.each([
    ['unanswered', { status: 'declined' as const }],
    ['window-unstated', { window: null }],
    ['window-mismatch', { window: { from: '2026-01-01', to: '2026-03-31' } }],
    ['definitions-unstated', { definitions: null }],
    ['filters-unstated', { filters: null }],
    ['figure-missing', { figures: [] }],
    ['counts-unstated', { figures: [{ name: 'paying', value: 120, counts: null }] }],
    ['counts-differ', { figures: [{ name: 'paying', value: 120, counts: 'users' as const }] }],
  ])('flags %s', (kind, overrides) => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question, overrides)] });

    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags.map((flag) => flag.kind)).toEqual([kind]);
  });

  it.each([
    ['nothing for an amount in the currency asked', 'CAD', []],
    ['currency-unstated', null, ['currency-unstated']],
    ['currency-differs', 'USD', ['currency-differs']],
  ])('flags %s', (_label, currency, kinds) => {
    const runDir = makeRunDir();
    const question = buildQuestion({ expected: [{ name: 'mrr', counts: 'amount', currency: 'CAD' }] });
    const answer = buildAnswer(question, {
      figures: [{ name: 'mrr', value: 1254.89, counts: 'amount', currency }],
    });
    writeRound({ runDir, questions: [question], answers: [answer] });

    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags.map((flag) => flag.kind)).toEqual(kinds);
  });

  it('flags a figure in another unit only when its unit differs from the expected one', () => {
    const runDir = makeRunDir();
    const question = buildQuestion({ expected: [{ name: 'active', counts: 'other', unit: 'subscriptions' }] });
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });
    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags).toEqual([]);

    const figures = [{ name: 'active', value: 212, counts: 'other' as const, unit: 'invoices' }];
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question, { figures })] });
    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags).toEqual([
      expect.objectContaining({ kind: 'counts-differ', detail: 'active counts invoices, asked for subscriptions' }),
    ]);
  });

  it('flags a question that the transcription does not answer', () => {
    const runDir = makeRunDir();
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });

    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags.map((flag) => flag.kind)).toEqual([
      'unanswered',
    ]);
  });

  it('flags totals whose parts do not sum to them, beyond the tolerance', () => {
    const runDir = makeRunDir();
    const total = buildQuestion({ id: 'SG-1-01', expected: [{ name: 'paying', counts: 'customers' }] });
    const split = buildQuestion({
      id: 'SG-1-02',
      expected: [
        { name: 'monthly', counts: 'customers' },
        { name: 'annual', counts: 'customers' },
      ],
    });
    writeRound({
      runDir,
      questions: [total, split],
      answers: [
        buildAnswer(total, { figures: [{ name: 'paying', value: 120, counts: 'customers' }] }),
        buildAnswer(split, {
          figures: [
            { name: 'monthly', value: 80, counts: 'customers' },
            { name: 'annual', value: 30, counts: 'customers' },
          ],
        }),
      ],
      reconcile: [
        { id: 'plan-split', total: 'SG-1-01.paying', parts: ['SG-1-02.monthly', 'SG-1-02.annual'], tolerance: 5 },
      ],
    });

    const { flags } = checkAnswers({ runDir, source: 'billing', round: 1 });

    expect(flags).toEqual([
      expect.objectContaining({ question: 'SG-1-01', kind: 'totals-do-not-reconcile', closedBy: null }),
    ]);
    expect(flags[0]?.detail).toContain('sum to 110, the total SG-1-01.paying is 120');
  });

  it('accepts totals within the tolerance', () => {
    const runDir = makeRunDir();
    const total = buildQuestion({ id: 'SG-1-01' });
    const split = buildQuestion({ id: 'SG-1-02', expected: [{ name: 'monthly', counts: 'customers' }] });
    writeRound({
      runDir,
      questions: [total, split],
      answers: [
        buildAnswer(total, { figures: [{ name: 'paying', value: 120, counts: 'customers' }] }),
        buildAnswer(split, { figures: [{ name: 'monthly', value: 118, counts: 'customers' }] }),
      ],
      reconcile: [{ id: 'all-monthly', total: 'SG-1-01.paying', parts: ['SG-1-02.monthly'], tolerance: 2 }],
    });

    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).flags).toEqual([]);
  });

  it('closes a flag once a clean follow-up answers its question, and keeps it open until then', () => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question, { definitions: null })] });
    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).open).toHaveLength(1);

    const followUp = buildQuestion({ id: 'RC-2-01', follows: 'RC-1-01', addresses: 'definitions-unstated' });
    writeRound({ runDir, round: 2, questions: [followUp], answers: [buildAnswer(followUp)] });

    expect(checkAnswers({ runDir, source: 'billing', round: 2 }).open).toEqual([]);
    expect(listOpenFlags(runDir)).toEqual([]);
  });

  it('keeps a flag open when a clean follow-up addresses another flag of the same question', () => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    writeRound({
      runDir,
      questions: [question],
      answers: [buildAnswer(question, { definitions: null, filters: null })],
    });
    checkAnswers({ runDir, source: 'billing', round: 1 });

    const definitions = buildQuestion({ id: 'RC-2-01', follows: 'RC-1-01', addresses: 'definitions-unstated' });
    const filters = buildQuestion({ id: 'RC-2-02', follows: 'RC-1-01', addresses: 'filters-unstated' });
    writeRound({
      runDir,
      round: 2,
      questions: [definitions, filters],
      answers: [buildAnswer(definitions), buildAnswer(filters, { status: 'unanswered' })],
    });

    const open = checkAnswers({ runDir, source: 'billing', round: 2 }).open;
    expect(open.map((flag) => `${flag.question}:${flag.kind}`)).toEqual([
      'RC-1-01:filters-unstated',
      'RC-2-02:unanswered',
    ]);
  });

  it('keeps two flags of one kind open until every follow-up that addresses the kind is clean', () => {
    const runDir = makeRunDir();
    const question = buildQuestion({
      expected: [
        { name: 'paying', counts: 'customers' },
        { name: 'trialing', counts: 'customers' },
      ],
    });
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question, { figures: [] })] });
    checkAnswers({ runDir, source: 'billing', round: 1 });

    const paying = buildQuestion({ id: 'RC-2-01', follows: 'RC-1-01', addresses: 'figure-missing' });
    const trialing = buildQuestion({ id: 'RC-2-02', follows: 'RC-1-01', addresses: 'figure-missing' });
    writeRound({
      runDir,
      round: 2,
      questions: [paying, trialing],
      answers: [buildAnswer(paying), buildAnswer(trialing, { status: 'declined' })],
    });
    expect(checkAnswers({ runDir, source: 'billing', round: 2 }).open).toHaveLength(3);

    writeRound({
      runDir,
      round: 2,
      questions: [paying, trialing],
      answers: [buildAnswer(paying), buildAnswer(trialing)],
    });
    expect(checkAnswers({ runDir, source: 'billing', round: 2 }).open).toEqual([]);
  });

  it('keeps a totals flag open when the figures of its follow-up still do not reconcile', () => {
    const runDir = makeRunDir();
    const total = buildQuestion();
    const part = buildQuestion({ id: 'RC-1-02', expected: [{ name: 'monthly', counts: 'customers' }] });
    const first = [{ id: 'paying-by-plan', total: 'RC-1-01.paying', parts: ['RC-1-02.monthly'], tolerance: 0 }];
    const answers = [
      buildAnswer(total, { figures: [{ name: 'paying', value: 100, counts: 'customers' }] }),
      buildAnswer(part, { figures: [{ name: 'monthly', value: 60, counts: 'customers' }] }),
    ];
    writeRound({ runDir, questions: [total, part], answers, reconcile: first });
    expect(checkAnswers({ runDir, source: 'billing', round: 1 }).open.map((flag) => flag.question)).toEqual([
      'RC-1-01',
    ]);

    const other = buildQuestion({ id: 'RC-2-01', expected: [{ name: 'annual', counts: 'customers' }] });
    const followUp = buildQuestion({
      id: 'RC-2-02',
      follows: 'RC-1-01',
      addresses: 'totals-do-not-reconcile',
      expected: [{ name: 'monthly', counts: 'customers' }],
    });
    const second = [
      { id: 'paying-by-plan-2', total: 'RC-1-01.paying', parts: ['RC-2-01.annual', 'RC-2-02.monthly'], tolerance: 0 },
    ];
    const buildSecondAnswers = (monthly: number) => [
      buildAnswer(other, { figures: [{ name: 'annual', value: 30, counts: 'customers' }] }),
      buildAnswer(followUp, { figures: [{ name: 'monthly', value: monthly, counts: 'customers' }] }),
    ];
    writeRound({ runDir, round: 2, questions: [other, followUp], answers: buildSecondAnswers(60), reconcile: second });
    const open = checkAnswers({ runDir, source: 'billing', round: 2 }).open;
    expect(open.map((flag) => `${flag.question}:${flag.kind}`)).toEqual([
      'RC-1-01:totals-do-not-reconcile',
      'RC-2-02:totals-do-not-reconcile',
    ]);

    writeRound({ runDir, round: 2, questions: [other, followUp], answers: buildSecondAnswers(70), reconcile: second });
    expect(checkAnswers({ runDir, source: 'billing', round: 2 }).open).toEqual([]);
  });

  it('closes a flag through a chain of follow-ups whose last one is clean', () => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question, { filters: null })] });
    checkAnswers({ runDir, source: 'billing', round: 1 });
    const second = buildQuestion({ id: 'RC-2-01', follows: 'RC-1-01', addresses: 'filters-unstated' });
    writeRound({ runDir, round: 2, questions: [second], answers: [buildAnswer(second, { filters: null })] });
    expect(checkAnswers({ runDir, source: 'billing', round: 2 }).open).toHaveLength(2);

    const third = buildQuestion({ id: 'RC-3-01', follows: 'RC-2-01', addresses: 'filters-unstated' });
    writeRound({ runDir, round: 3, questions: [third], answers: [buildAnswer(third)] });

    expect(checkAnswers({ runDir, source: 'billing', round: 3 }).open).toEqual([]);
  });

  it('refuses a round whose answers the personal-data scan has not ingested', () => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    const roundDir = writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });
    rmSync(path.join(roundDir, 'ingest.json'));

    expect(() => checkAnswers({ runDir, source: 'billing', round: 1 })).toThrow(
      expect.objectContaining({ code: 'not-ingested' }),
    );
  });

  it('refuses an answer to a question that the plan does not ask', () => {
    const runDir = makeRunDir();
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(buildQuestion({ id: 'RC-1-09' }))] });

    expect(() => checkAnswers({ runDir, source: 'billing', round: 1 })).toThrow(
      expect.objectContaining({ code: 'unknown-question' }),
    );
  });
});

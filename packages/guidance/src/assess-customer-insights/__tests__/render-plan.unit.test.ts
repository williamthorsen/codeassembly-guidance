import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buildPlanMessages, renderPlan } from '../render-plan.ts';
import type { QuestionPlan } from '../schemas.ts';
import {
  buildInputsData,
  buildQuestion,
  makeRunDir,
  RELAY_SOURCE,
  writeInputsData,
  writeRound,
} from '../test-utils/run-fixture.ts';

const TERMS = 'Answer with aggregates only.';
const REMINDER_PATTERN = /^Message (\d+) of (\d+)\. /;

describe(buildPlanMessages, () => {
  it('keeps every message within the limit, with the terms in the first and a reminder in each later one', () => {
    const plan = buildPlan(12);

    const messages = buildPlanMessages(plan, 300);

    expect(messages.length).toBeGreaterThan(1);
    expect(messages.every((message) => message.text.length <= 300)).toBe(true);
    expect(messages.map((message) => message.text.includes(TERMS))).toEqual([
      true,
      ...messages.slice(1).map(() => false),
    ]);
    expect(messages.slice(1).map((message) => REMINDER_PATTERN.exec(message.text)?.slice(1))).toEqual(
      messages.slice(1).map((message) => [String(message.number), String(messages.length)]),
    );
  });

  it('asks every question once, in plan order, with its text whole', () => {
    const plan = buildPlan(12);

    const messages = buildPlanMessages(plan, 300);

    expect(messages.flatMap((message) => message.questions)).toEqual(plan.questions.map((question) => question.id));
    for (const question of plan.questions) {
      const holders = messages.filter((message) => message.text.includes(`**${question.id}**: ${question.text}`));
      expect(holders).toHaveLength(1);
    }
  });

  it.each([
    ['keeps a question that fills the message to the limit', 0, [['RC-1-01', 'RC-1-02']]],
    ['starts a message for a question that exceeds the limit by one character', -1, [['RC-1-01'], ['RC-1-02']]],
  ])('%s', (_label, slack, expected) => {
    const plan = buildPlan(2);
    const whole = buildPlanMessages(plan, null)[0]?.text.length ?? 0;

    const messages = buildPlanMessages(plan, whole + slack);

    expect(messages.map((message) => message.questions)).toEqual(expected);
  });

  it('puts every question in one message when the source does not have a limit', () => {
    const plan = buildPlan(12);

    const messages = buildPlanMessages(plan, null);

    expect(messages.map((message) => message.questions)).toEqual([plan.questions.map((question) => question.id)]);
    expect(messages[0]?.text.startsWith(TERMS)).toBe(true);
  });

  it.each([
    ['the terms and the first question', 40, /terms.*RC-1-01/],
    ['a reminder and a later question', 150, /reminder.*RC-1-02/],
  ])('refuses a plan in which %s exceed the limit, naming the question', (_label, limit, pattern) => {
    const plan = buildPlan(2, { 1: 'x'.repeat(200) });

    expect(() => buildPlanMessages(plan, limit)).toThrow(
      expect.objectContaining({ code: 'message-too-long', message: expect.stringMatching(pattern) }),
    );
  });
});

describe(renderPlan, () => {
  it('writes each message under its own heading and reports its length and its questions', () => {
    const runDir = makeRunDir();
    writeInputsData(runDir, buildInputsData({ sources: [{ ...RELAY_SOURCE, messageLimit: 300 }] }));
    const plan = buildPlan(12);
    const roundDir = writeRound({ runDir, questions: plan.questions, answers: [], terms: TERMS });

    const result = renderPlan({ runDir, source: 'billing', round: 1 });

    const expected = buildPlanMessages(plan, 300);
    expect(result).toEqual({
      path: `${roundDir}/plan.md`,
      limit: 300,
      messages: expected.map(({ number, text, questions }) => ({ number, length: text.length, questions })),
    });
    const sections = readFileSync(result.path, 'utf8')
      .split(/^## Message \d+ of \d+$/m)
      .slice(1)
      .map((section) => section.trim());
    expect(sections).toEqual(expected.map((message) => message.text));
  });

  it('renders one message for a source that does not have a limit', () => {
    const runDir = makeRunDir();
    writeInputsData(runDir, buildInputsData({ sources: [{ ...RELAY_SOURCE, messageLimit: null }] }));
    writeRound({ runDir, questions: buildPlan(12, { 0: 'x'.repeat(5000) }).questions, answers: [] });

    expect(renderPlan({ runDir, source: 'billing', round: 1 })).toMatchObject({ limit: null, messages: [{}] });
  });

  it('refuses a source whose message limit the inputs do not record', () => {
    const runDir = makeRunDir();
    const { messageLimit: _messageLimit, ...withoutLimit } = RELAY_SOURCE;
    writeInputsData(runDir, buildInputsData({ sources: [withoutLimit] }));
    writeRound({ runDir, questions: [buildQuestion()], answers: [] });

    expect(() => renderPlan({ runDir, source: 'billing', round: 1 })).toThrow(
      expect.objectContaining({ code: 'pending-inputs' }),
    );
  });
});

// region | Helpers

/**
 * Returns a plan of `count` questions of round 1, each with a text of about 60 characters unless `texts` replaces it.
 */
function buildPlan(count: number, texts: Record<number, string> = {}): QuestionPlan {
  return {
    source: 'billing',
    round: 1,
    terms: TERMS,
    questions: Array.from({ length: count }, (_, index) =>
      buildQuestion({
        id: `RC-1-${String(index + 1).padStart(2, '0')}`,
        text: texts[index] ?? `How many accounts were paying at the end of month ${index + 1}?`,
      }),
    ),
    reconcile: [],
  };
}

// endregion | Helpers

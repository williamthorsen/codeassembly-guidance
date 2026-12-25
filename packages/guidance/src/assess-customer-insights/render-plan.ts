/** Renders a relay round's question plan as the messages that the developer pastes into the source. */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { getRoundDir, readInputs, readJsonFile, requireRelaySource } from './run-files.ts';
import { type QuestionPlan, QuestionPlanSchema } from './schemas.ts';

/** One message of a rendered plan: its position, its text, and the IDs of the questions that it asks. */
export interface PlanMessage {
  number: number;
  text: string;
  questions: string[];
}

const PART_SEPARATOR = '\n\n';

/**
 * Packs a plan's questions, in plan order, into messages whose length in UTF-16 code units is at most `limit`, or into
 * one message when `limit` is null. The first message opens with the plan's terms and each later one with a reminder
 * of them. Refuses a plan in which an opening and one question exceed the limit.
 */
export function buildPlanMessages(plan: QuestionPlan, limit: number | null): PlanMessage[] {
  const terms = plan.terms.trim();
  // The count of messages is known only after packing, so each later message reserves the longest reminder.
  const reservedLength = buildReminder(plan.questions.length, plan.questions.length).length;
  const groups: Array<{ length: number; blocks: string[]; questions: string[] }> = [];
  for (const question of plan.questions) {
    const block = `**${question.id}**: ${question.text.trim()}`;
    const addedLength = PART_SEPARATOR.length + block.length;
    const current = groups.at(-1);
    if (current !== undefined && (limit === null || current.length + addedLength <= limit)) {
      current.length += addedLength;
      current.blocks.push(block);
      current.questions.push(question.id);
      continue;
    }
    const length = (groups.length === 0 ? terms.length : reservedLength) + addedLength;
    if (limit !== null && length > limit) {
      throw new CommandError(
        'message-too-long',
        `the ${groups.length === 0 ? 'terms' : 'reminder'} and the question ${question.id} take ${length} characters in one message, and the limit is ${limit}`,
      );
    }
    groups.push({ length, blocks: [block], questions: [question.id] });
  }
  return groups.map((group, index) => ({
    number: index + 1,
    text: [index === 0 ? terms : buildReminder(index + 1, groups.length), ...group.blocks].join(PART_SEPARATOR),
    questions: group.questions,
  }));
}

/**
 * Writes `plan.md` beside the round's `plan.json`, one section per message, within the message limit that the inputs
 * record for the source.
 */
export function renderPlan(input: { runDir: string; source: string; round: number }): {
  path: string;
  limit: number | null;
  messages: Array<{ number: number; length: number; questions: string[] }>;
} {
  requireRelaySource(input.runDir, input.source);
  const limit = readInputs(input.runDir).sources.find((source) => source.id === input.source)?.messageLimit;
  if (limit === undefined) {
    throw new CommandError(
      'pending-inputs',
      `inputs.md leaves pending: the message limit of the relay source "${input.source}"`,
    );
  }
  const roundDir = getRoundDir(input.runDir, input.source, input.round);
  const plan = readJsonFile(path.join(roundDir, 'plan.json'), QuestionPlanSchema, 'missing-plan');
  const messages = buildPlanMessages(plan, limit);
  const planPath = path.join(roundDir, 'plan.md');
  writeFileSync(
    planPath,
    `${[
      `# Question plan: ${plan.source}, round ${plan.round}`,
      'Paste the text under each heading into the source as one message, in order and without the heading.',
      ...messages.flatMap((message) => [`## Message ${message.number} of ${messages.length}`, message.text]),
    ].join(PART_SEPARATOR)}\n`,
  );
  return {
    path: planPath,
    limit,
    messages: messages.map(({ number, text, questions }) => ({ number, length: text.length, questions })),
  };
}

// region | Helpers

/** Returns the line that opens each message after the first. */
function buildReminder(number: number, count: number): string {
  return `Message ${number} of ${count}. The terms and answer rules of message 1 apply.`;
}

// endregion | Helpers

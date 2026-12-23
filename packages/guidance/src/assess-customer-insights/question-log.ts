/** Renders the question log of a customer-insights report from the run's plans, answers, and flags. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { AggregatePlanSchema } from './dump-schemas.ts';
import { getFileSourceDir, getRoundDir, listFileSources, listRounds, listSources, readJsonFile } from './run-files.ts';
import { type Answers, AnswersSchema, FlagsSchema, QuestionPlanSchema } from './schemas.ts';
import { escapeTableCell } from './table-cell.ts';

/**
 * Renders each relay source's questions with their status and their open flags, then each file source's aggregates
 * with their status.
 */
export function renderQuestionLog(runDir: string): string {
  const rows: string[] = [];
  for (const source of listSources(runDir)) {
    for (const round of listRounds(runDir, source)) {
      const roundDir = getRoundDir(runDir, source, round);
      const planPath = path.join(roundDir, 'plan.json');
      if (!existsSync(planPath)) continue;
      const plan = readJsonFile(planPath, QuestionPlanSchema, 'missing-plan');
      const answersPath = path.join(roundDir, 'answers.json');
      const answers = existsSync(answersPath)
        ? readJsonFile(answersPath, AnswersSchema, 'missing-transcription').answers
        : [];
      const flagsPath = path.join(roundDir, 'flags.json');
      const flags = existsSync(flagsPath) ? readJsonFile(flagsPath, FlagsSchema, 'missing-flags').flags : [];
      for (const question of plan.questions) {
        const status = answers.find((answer) => answer.id === question.id)?.status ?? 'not transcribed';
        const open = flags
          .filter((flag) => flag.question === question.id && flag.closedBy === null)
          .map((flag) => flag.kind);
        rows.push(
          `| ${source} | ${round} | ${question.id} | ${escapeTableCell(question.text)} | ${status} | ${open.length === 0 ? 'none' : open.join(', ')} |`,
        );
      }
    }
  }
  for (const source of listFileSources(runDir)) {
    const dir = getFileSourceDir(runDir, source);
    const planPath = path.join(dir, 'plan.json');
    if (!existsSync(planPath)) continue;
    const plan = readJsonFile(planPath, AggregatePlanSchema, 'missing-plan');
    const answersPath = path.join(dir, 'answers.json');
    const answers: Answers['answers'] = existsSync(answersPath)
      ? readJsonFile(answersPath, AnswersSchema, 'missing-answers').answers
      : [];
    for (const aggregate of plan.aggregates) {
      const status = answers.find((answer) => answer.id === aggregate.id)?.status ?? 'not computed';
      rows.push(`| ${source} | - | ${aggregate.id} | ${escapeTableCell(aggregate.text)} | ${status} | none |`);
    }
  }
  if (rows.length === 0) return 'The run did not ask any question.';
  return [
    '| Source | Round | ID | Question | Status | Open flags |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

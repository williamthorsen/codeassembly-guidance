/** Resolves evidence that cites a figure or a table of an answered question or aggregate. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import type { FigureEvidence, TableEvidence } from './finding-schemas.ts';
import { getFileSourceDir, getRoundDir, listFileSources, listRounds, listSources, readJsonFile } from './run-files.ts';
import { type Answers, AnswersSchema } from './schemas.ts';

export type Answer = Answers['answers'][number];

/** Describes a cited figure, or a cited table with the row, the column, or the cell that the evidence uses. */
export function describeAnswerEvidence(item: FigureEvidence | TableEvidence): string {
  if ('figure' in item) return `${item.source} ${item.question} (${item.figure})`;
  const cell = [item.row, item.column].filter((label) => label !== undefined).join(', ');
  return `${item.source} ${item.question} (table ${item.table}${cell === '' ? '' : `: ${cell}`})`;
}

/**
 * Returns the part of an evidence item that an answer does not contain, named for a message, or null when the answer
 * contains the figure, or the table with the cited row and column. Names and labels match exactly.
 */
export function findAbsentPart(item: FigureEvidence | TableEvidence, answer: Answer): string | null {
  if ('figure' in item) {
    return answer.figures.some((figure) => figure.name === item.figure) ? null : `the figure ${item.figure}`;
  }
  const table = answer.tables.find((candidate) => candidate.name === item.table);
  if (table === undefined) return `the table ${item.table}`;
  if (item.row !== undefined && !table.rows.includes(item.row)) return `the row "${item.row}" of ${item.table}`;
  if (item.column !== undefined && !table.columns.includes(item.column)) {
    return `the column "${item.column}" of ${item.table}`;
  }
  return null;
}

/** Returns the key of an answer in the map that `readAnswered` returns. */
export function keyAnswer(source: string, question: string): string {
  return `${source}:${question}`;
}

/** Reads the answered questions of every relay round and the answered aggregates of every file source, by key. */
export function readAnswered(runDir: string): Map<string, Answer> {
  const answered = new Map<string, Answer>();
  const answerFiles = [
    ...listSources(runDir).flatMap((source) =>
      listRounds(runDir, source).map((round) => ({
        source,
        file: path.join(getRoundDir(runDir, source, round), 'answers.json'),
      })),
    ),
    ...listFileSources(runDir).map((source) => ({
      source,
      file: path.join(getFileSourceDir(runDir, source), 'answers.json'),
    })),
  ];
  for (const { source, file } of answerFiles) {
    if (!existsSync(file)) continue;
    for (const answer of readJsonFile(file, AnswersSchema, 'missing-transcription').answers) {
      if (answer.status === 'answered') answered.set(keyAnswer(source, answer.id), answer);
    }
  }
  return answered;
}

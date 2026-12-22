/** The stage 5 challenge: the challengers' batches of finding rows, and the check that a challenge covers its rows. */
import path from 'node:path';

import { checkBatchCoverage } from './batch-coverage.ts';
import { CommandError } from './command-error.ts';
import { type ChallengeItem, ChallengeSchema } from './queue-input-schemas.ts';
import type { QueueRow } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { type ChallengeInput, ChallengeInputSchema, type RunRecord } from './run-record-schemas.ts';

/** The most finding rows that one challenger receives. */
export const CHALLENGE_BATCH_SIZE = 45;

/**
 * Splits the queue's finding rows, in row order, into batches of at most `CHALLENGE_BATCH_SIZE`, each row with its
 * finding, refutation, and recommendation. Refuses a finding row without a recommendation.
 */
export function buildChallengeBatches(rows: readonly QueueRow[]): ChallengeInput[] {
  const findings = rows.flatMap((row) => (row.type === 'finding' ? [row] : []));
  const unrecommended = findings.filter((row) => row.recommendation === null).map((row) => row.id);
  if (unrecommended.length > 0) {
    throw new CommandError(
      'invalid-input',
      `queue.json has finding rows without a recommendation: ${unrecommended.join(', ')}; write recommendations.json and run \`queue\` again`,
    );
  }
  const entries: ChallengeInput['rows'] = [];
  for (const { id, item, refutation, recommendation } of findings) {
    if (recommendation !== null) entries.push({ row: id, item, refutation, recommendation });
  }
  const batches: ChallengeInput[] = [];
  for (let start = 0; start < entries.length; start += CHALLENGE_BATCH_SIZE) {
    batches.push({ rows: entries.slice(start, start + CHALLENGE_BATCH_SIZE) });
  }
  return batches;
}

/**
 * Refuses challenge items that do not name each of `rows` exactly once, naming each missing, extra, and repeated row.
 */
export function checkChallengeCoverage(items: readonly ChallengeItem[], rows: readonly string[], file: string): void {
  checkBatchCoverage(
    items.map(({ row }) => row),
    rows,
    'rows',
    file,
  );
}

/** Returns the row IDs of every challenge batch that the run record names. */
export function readBatchedRows(runDir: string, record: RunRecord): Set<string> {
  return new Set(
    (record.challengeInput?.batches ?? []).flatMap(({ input }) =>
      readInput(path.join(runDir, input), ChallengeInputSchema).rows.map(({ row }) => row),
    ),
  );
}

/** Validates the challenge `file` and refuses one that does not cover each row of the challenger's input `batch`. */
export function validateChallenge(file: string, batch: string): void {
  const rows = readInput(batch, ChallengeInputSchema).rows.map(({ row }) => row);
  checkChallengeCoverage(readInput(file, ChallengeSchema).items, rows, file);
}

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildChallengeBatches, CHALLENGE_BATCH_SIZE } from '../challenge-input.ts';
import { runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import { ChallengeSchema } from '../queue-input-schemas.ts';
import { QueueFileSchema, type QueueRow } from '../queue-schemas.ts';
import { readRunRecord } from '../run-record.ts';
import { ChallengeInputSchema } from '../run-record-schemas.ts';
import { buildAddedRun, runQueue } from '../test-utils/build-added-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildRecommendedRun, RECOMMENDED_RUN_QUEUE_FLAGS } from '../test-utils/build-recommended-run.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const CONTEXT = buildContext('/nowhere');

describe('challenge-input', () => {
  it('writes one batch of the finding rows with their recommendations and records it', () => {
    const runDir = buildRecommendedRun();

    const result = runCli(['challenge-input', '--run-dir', runDir], CONTEXT);

    const batch = { input: 'challenges/batch-01.json', output: 'challenges/challenge-01.json', counts: { rows: 3 } };
    expect(result).toEqual({ ok: true, batches: [batch] });
    expect(readRunRecord(runDir).challengeInput).toEqual({ batches: [batch] });
    const input = ChallengeInputSchema.parse(readJson(path.join(runDir, batch.input)));
    expect(input.rows.map(({ row }) => row)).toEqual(['M01', 'M02', 'M03']);
    expect(input.rows[2]).toMatchObject({
      item: { id: 'M03' },
      refutation: { verdict: 'upheld', argument: 'No owner check.' },
      recommendation: { disposition: 'changed', likelihood: 2, impact: 3, reason: 'Admins only.' },
    });
  });

  it('refuses a run without a queue', () => {
    const result = runCli(['challenge-input', '--run-dir', buildReviewedRun()], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'missing-queue' });
  });

  it('refuses a finding row without a recommendation, naming it', () => {
    const runDir = buildReviewedRun();
    runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

    const result = runCli(['challenge-input', '--run-dir', runDir], CONTEXT);

    expect(result).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('M01, M02, M03'),
    });
  });

  it('refuses a later run when every finding row is already in a batch', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);

    expect(runCli(['challenge-input', '--run-dir', runDir], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('batches only the rows that the reviewer added since the earlier batches, numbered after them', () => {
    const runDir = buildAddedRun({ refuted: true });

    const result = runCli(['challenge-input', '--run-dir', runDir], CONTEXT);

    const batch = { input: 'challenges/batch-02.json', output: 'challenges/challenge-02.json', counts: { rows: 1 } };
    expect(result).toEqual({ ok: true, batches: [batch] });
    const input = ChallengeInputSchema.parse(JSON.parse(readFileSync(path.join(runDir, batch.input), 'utf8')));
    expect(input.rows.map(({ row }) => row)).toEqual(['M04']);
    expect(readRunRecord(runDir).challengeInput?.batches.map(({ input }) => input)).toEqual([
      'challenges/batch-01.json',
      'challenges/batch-02.json',
    ]);
    expect(readJournal(runDir).findLast(({ type }) => type === 'challenges-batched')?.data).toMatchObject({
      counts: { batches: 1, rows: 1 },
    });
  });

  it('attaches the later challenge to the added row once its challenger writes it', () => {
    const runDir = buildAddedRun({ refuted: true });
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    const challenge = { row: 'M04', verdict: 'agree', argument: 'The filter is missing.', evidence: ['app/db.ts:2'] };
    writeFileSync(path.join(runDir, 'challenges', 'challenge-02.json'), JSON.stringify({ items: [challenge] }));

    expect(runQueue(runDir)).toMatchObject({ ok: true });

    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    expect(queue.rows.find(({ id }) => id === 'M04')).toMatchObject({ challenge: { verdict: 'agree' } });
  });
});

describe('buildChallengeBatches', () => {
  it('splits the finding rows at the batch size, in row order, and leaves out other rows', () => {
    const queue = QueueFileSchema.parse(readJson(path.join(buildRecommendedRun(), 'queue.json')));
    const finding = queue.rows.find((row) => row.type === 'finding');
    if (finding === undefined) throw new Error('expected a finding row');
    const count = CHALLENGE_BATCH_SIZE + 2;
    const rows: QueueRow[] = [
      ...Array.from({ length: count }, (_, index) => ({ ...finding, id: `M${String(index + 1).padStart(2, '0')}` })),
      ...queue.rows.filter((row) => row.type !== 'finding'),
    ];

    const batches = buildChallengeBatches(rows);

    expect(batches.map(({ rows: batchRows }) => batchRows.length)).toEqual([CHALLENGE_BATCH_SIZE, 2]);
    expect(batches[1]?.rows.map(({ row }) => row)).toEqual([`M${CHALLENGE_BATCH_SIZE + 1}`, `M${count}`]);
  });

  it('returns no batches for a queue without finding rows', () => {
    expect(buildChallengeBatches([])).toEqual([]);
  });
});

describe('validate --kind challenge', () => {
  it('accepts a challenge that covers each row of its batch once', () => {
    const { runDir, batch } = buildBatch();
    const file = writeChallenge(runDir, [agree('M01'), disagree('M02'), agree('M03')]);

    expect(runCli(['validate', '--kind', 'challenge', '--file', file, '--batch', batch], CONTEXT)).toEqual({
      ok: true,
      kind: 'challenge',
      file,
    });
  });

  it.each([
    ['a missing row', [agree('M01'), agree('M02')], 'does not cover M03'],
    ['an extra row', [agree('M01'), agree('M02'), agree('M03'), agree('M04')], 'outside its batch: M04'],
  ])('refuses %s', (_label, items, message) => {
    const { runDir, batch } = buildBatch();
    const file = writeChallenge(runDir, items);

    expect(runCli(['validate', '--kind', 'challenge', '--file', file, '--batch', batch], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining(message),
    });
  });

  it('refuses a challenge without --batch, and --batch with another kind', () => {
    const { runDir, batch } = buildBatch();
    const file = writeChallenge(runDir, [agree('M01')]);

    expect(runCli(['validate', '--kind', 'challenge', '--file', file], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(runCli(['validate', '--kind', 'refutation', '--file', file, '--batch', batch], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

describe('ChallengeSchema', () => {
  it.each([
    ['a row named twice', [agree('M01'), agree('M01')]],
    ['an agreement with a disposition', [{ ...agree('M01'), disposition: 'rejected' }]],
    ['a disagreement without a disposition', [{ ...agree('M01'), verdict: 'disagree' }]],
    ['`changed` without a severity', [{ ...disagree('M01'), disposition: 'changed' }]],
    ['a severity on `rejected`', [{ ...disagree('M01'), likelihood: 1, impact: 1 }]],
    ['evidence without a line', [{ ...agree('M01'), evidence: ['app/db.ts'] }]],
    ['a row that is not a finding', [agree('U01')]],
    ['`consolidated` without `into`', [{ ...disagree('M01'), disposition: 'consolidated' }]],
    ['`into` on `rejected`', [{ ...disagree('M01'), into: ['M02'] }]],
    ['a consolidation into itself', [{ ...disagree('M01'), disposition: 'consolidated', into: ['M01'] }]],
  ])('refuses %s', (_label, items) => {
    expect(ChallengeSchema.safeParse({ items }).success).toBe(false);
  });

  it('accepts a disagreement that consolidates the finding into another', () => {
    const item = { ...disagree('M03'), disposition: 'consolidated', into: ['M01'] };

    expect(ChallengeSchema.safeParse({ items: [item] }).success).toBe(true);
  });

  it('accepts a disagreement that changes only the severity', () => {
    const item = { ...disagree('M03'), disposition: 'changed', likelihood: 3, impact: 3, condition: null };

    expect(ChallengeSchema.safeParse({ items: [item] }).success).toBe(true);
  });
});

// region | Helpers

/** Builds a challenge item that agrees with its row's recommendation. */
function agree(row: string): Record<string, unknown> {
  return { row, verdict: 'agree', argument: 'The recommendation holds.', evidence: ['app/db.ts:3'] };
}

/** Writes a recommended run's challenge input and returns the run directory and its one batch's path. */
function buildBatch(): { runDir: string; batch: string } {
  const runDir = buildRecommendedRun();
  runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
  return { runDir, batch: path.join(runDir, 'challenges', 'batch-01.json') };
}

/** Builds a challenge item that disagrees with its row's recommendation and would reject the finding. */
function disagree(row: string): Record<string, unknown> {
  return {
    row,
    verdict: 'disagree',
    disposition: 'rejected',
    argument: 'The handler checks the owner upstream.',
    evidence: ['app/server.ts:10-14'],
  };
}

/** Reads and parses a JSON file. */
function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Writes the run's first challenge with the given items and returns its path. */
function writeChallenge(runDir: string, items: ReadonlyArray<Record<string, unknown>>): string {
  const file = path.join(runDir, 'challenges', 'challenge-01.json');
  writeFileSync(file, JSON.stringify({ items }));
  return file;
}

// endregion | Helpers

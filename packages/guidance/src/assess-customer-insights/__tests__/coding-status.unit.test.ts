import { copyFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import type { Coder } from '../coding-schemas.ts';
import { getBatchPath, getCodingDir, getCodingsPath, getFileSourceDir, writeJsonFile } from '../run-files.ts';
import { buildCodebook, INVOICE_EXCERPT, makeCodingRun, writeCodings } from '../test-utils/coding-fixture.ts';
import { buildConversationLines, SOURCE_ID } from '../test-utils/prepared-source.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };
const INVOICE = { theme: 'T01', excerpt: INVOICE_EXCERPT };

// Four conversations fit one batch per coder, and the shared subset is the whole sample.
const LINES = buildConversationLines(4);
const THEMED = LINES.map((line) => ({ id: line.id, themes: [INVOICE] }));
const ONE_UNTHEMED = THEMED.map((entry, index) => (index === 0 ? { ...entry, themes: [] } : entry));

describe('coding-status', () => {
  it.each([
    {
      step: 'prepare',
      missing: (runDir: string) => path.join(getFileSourceDir(runDir, SOURCE_ID), 'conversations.jsonl'),
    },
    { step: 'plan', missing: (runDir: string) => path.join(getCodingDir(runDir, SOURCE_ID), 'assignments.json') },
    { step: 'draft', missing: (runDir: string) => path.join(getCodingDir(runDir, SOURCE_ID), 'codebook.json') },
  ])('reports $step while the file that the step writes does not exist', async ({ step, missing }) => {
    const runDir = await makeCodingRun(LINES);
    rmSync(missing(runDir));

    expect(await run(runDir)).toEqual({ ok: true, step, pending: [], codebookVersion: null });
  });

  it('reports first-pass with only the first-coder batches that are not coded, each with its paths', async () => {
    const runDir = await makeCodingRun(buildConversationLines(30), '--batch-size', '20');
    writeCodings(
      runDir,
      'first',
      1,
      buildConversationLines(20).map((line) => ({ id: line.id, themes: [INVOICE] })),
    );

    expect(await run(runDir)).toEqual({
      ok: true,
      step: 'first-pass',
      pending: [
        {
          coder: 'first',
          batch: 2,
          batchPath: getBatchPath(runDir, SOURCE_ID, 'first', 2),
          codingsPath: getCodingsPath(runDir, SOURCE_ID, 'first', 2),
        },
      ],
      codebookVersion: 1,
    });
  });

  it.each([
    { name: 'has a refusal', write: (runDir: string) => writeCodings(runDir, 'first', 1, [THEMED[0] ?? fail()]) },
    {
      name: 'does not parse',
      write: (runDir: string) => writeFileSync(writeCodings(runDir, 'first', 1, THEMED), '{"coder": "first"'),
    },
    {
      name: 'declares another coder',
      write: (runDir: string) =>
        copyFileSync(writeCodings(runDir, 'second', 1, THEMED), getCodingsPath(runDir, SOURCE_ID, 'first', 1)),
    },
  ])('counts a batch as pending when its codings file $name', async ({ write }) => {
    const runDir = await makeCodingRun(LINES);
    write(runDir);

    expect(await run(runDir)).toMatchObject({ step: 'first-pass', pending: [{ coder: 'first', batch: 1 }] });
  });

  it('reports collect once every first-coder batch is coded', async () => {
    const runDir = await makeCodingRun(LINES);
    writeCodings(runDir, 'first', 1, THEMED);

    expect(await run(runDir)).toMatchObject({ step: 'collect', pending: [] });
  });

  it('reports revise when the first pass left a customer conversation without a theme', async () => {
    const runDir = await makeCollectedRun(ONE_UNTHEMED);

    expect(await run(runDir)).toMatchObject({ step: 'revise', pending: [], codebookVersion: 1 });
  });

  it('skips the revision when the first pass left none, and reports only the second coder as pending', async () => {
    const runDir = await makeCollectedRun(THEMED);

    expect(await listPendingCoders(runDir)).toEqual({ step: 'second-pass', coders: ['second'] });
  });

  it("after a revision, counts the first coder's codings of the earlier version as pending", async () => {
    const runDir = await makeRevisedRun();

    expect(await listPendingCoders(runDir)).toEqual({ step: 'second-pass', coders: ['first', 'second'] });
  });

  it('reports tally once both coders coded under the revised codebook, and done once the theme file exists', async () => {
    const runDir = await makeRevisedRun();
    writeCodings(runDir, 'first', 1, ONE_UNTHEMED, 2);
    writeCodings(runDir, 'second', 1, ONE_UNTHEMED, 2);

    expect(await run(runDir)).toMatchObject({ step: 'tally', pending: [], codebookVersion: 2 });

    expect(await runCli(['tally-themes', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT)).toMatchObject({
      ok: true,
    });
    expect(await run(runDir)).toMatchObject({ step: 'done', pending: [] });
  });
});

// region | Helpers

/** Throws for a fixture index that does not exist. */
function fail(): never {
  throw new Error('the fixture does not have that conversation');
}

/** Returns the step and the distinct coders of the pending batches. */
async function listPendingCoders(runDir: string): Promise<{ step: unknown; coders: Coder[] }> {
  const result = await run(runDir);
  const pending: unknown = result['pending'];
  const coders = Array.isArray(pending)
    ? pending.map((entry: unknown) => (isPending(entry) ? entry.coder : fail()))
    : fail();
  return { step: result['step'], coders: [...new Set(coders)] };
}

/** Reports whether a value is a pending entry that names its coder. */
function isPending(value: unknown): value is { coder: Coder } {
  return typeof value === 'object' && value !== null && 'coder' in value;
}

/** Creates a run whose first pass has those codings, and runs `collect-unthemed` on it. */
async function makeCollectedRun(codings: Parameters<typeof writeCodings>[3]): Promise<string> {
  const runDir = await makeCodingRun(LINES);
  writeCodings(runDir, 'first', 1, codings);
  const result = await runCli(['collect-unthemed', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);
  if (result['ok'] !== true) throw new Error(`collect-unthemed failed: ${JSON.stringify(result)}`);
  return runDir;
}

/** Creates a collected run with an unthemed conversation, and raises its codebook to version 2. */
async function makeRevisedRun(): Promise<string> {
  const runDir = await makeCollectedRun(ONE_UNTHEMED);
  writeJsonFile(path.join(getCodingDir(runDir, SOURCE_ID), 'codebook.json'), { ...buildCodebook(), version: 2 });
  return runDir;
}

/** Runs `coding-status` on the prepared source. */
async function run(runDir: string) {
  return runCli(['coding-status', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);
}

// endregion | Helpers

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { ConversationLineSchema } from '../conversation-schemas.ts';
import { getCodingDir } from '../run-files.ts';
import { INVOICE_EXCERPT, makeCodingRun, writeCodings } from '../test-utils/coding-fixture.ts';
import { buildConversationLines, SOURCE_ID } from '../test-utils/prepared-source.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };
const INVOICE = { theme: 'T01', excerpt: INVOICE_EXCERPT };

describe('collect-unthemed', () => {
  it('writes the customer conversations that the first coder coded without a theme, without any text in its result', async () => {
    const runDir = await makeCodingRun(buildConversationLines(4));
    writeCodings(runDir, 'first', 1, [
      { id: 'C0001', themes: [INVOICE] },
      { id: 'C0002', themes: [] },
      { id: 'C0003', customerConversation: false, themes: [] },
      { id: 'C0004', themes: [] },
    ]);

    const result = await run(runDir);

    const file = path.join(getCodingDir(runDir, SOURCE_ID), 'unthemed-v01.jsonl');
    expect(result).toEqual({ ok: true, path: file, codebookVersion: 1, customerConversations: 3, unthemed: 2 });
    const ids = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => ConversationLineSchema.parse(JSON.parse(line)).id);
    expect(ids).toEqual(['C0002', 'C0004']);
    expect(JSON.stringify(result)).not.toMatch(/invoice/i);
  });

  it('needs only the first coder, and refuses with uncoded-batch while a first-coder batch is uncoded', async () => {
    const runDir = await makeCodingRun(buildConversationLines(30), '--batch-size', '20');
    writeCodings(
      runDir,
      'first',
      1,
      buildConversationLines(20).map((line) => ({ id: line.id, themes: [] })),
    );

    expect(await run(runDir)).toMatchObject({
      ok: false,
      error: 'uncoded-batch',
      batches: [{ coder: 'first', batch: 2 }],
    });
  });

  it('refuses with codings-refused while a first-coder codings file names another codebook version', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    writeCodings(
      runDir,
      'first',
      1,
      [
        { id: 'C0001', themes: [] },
        { id: 'C0002', themes: [] },
        { id: 'C0003', themes: [] },
      ],
      2,
    );

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'codings-refused' });
  });
});

// region | Helpers

/** Runs `collect-unthemed` on the prepared source. */
async function run(runDir: string) {
  return runCli(['collect-unthemed', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);
}

// endregion | Helpers

import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { getBatchPath, getCodingDir, getFileSourceDir } from '../run-files.ts';
import { EXPORT_EXCERPT, INVOICE_EXCERPT, makeCodingRun, writeCodings } from '../test-utils/coding-fixture.ts';
import { buildConversationLine, buildConversationLines, SOURCE_ID } from '../test-utils/prepared-source.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };
const IDS = ['C0001', 'C0002', 'C0003'];

describe('check-codings', () => {
  it('passes codings whose themes and excerpts fit, and reports counts without any text', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, [
      {
        id: 'C0001',
        themes: [
          { theme: 'T01', excerpt: INVOICE_EXCERPT },
          { theme: 'T02', excerpt: EXPORT_EXCERPT },
        ],
      },
      { id: 'C0002', themes: [{ theme: 'T01', excerpt: INVOICE_EXCERPT }] },
      { id: 'C0003', themes: [] },
    ]);

    const result = await run(runDir, file);

    expect(result).toEqual({
      ok: true,
      file,
      coder: 'first',
      batch: 1,
      passed: true,
      conversations: 3,
      codings: 3,
      excerptLength: { min: 15, max: 300 },
      refusals: [],
    });
    expect(JSON.stringify(result)).not.toMatch(/invoice|export the/i);
  });

  it('accepts an excerpt that differs from its message only in whitespace', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, [
      { id: 'C0001', themes: [{ theme: 'T02', excerpt: ' cannot   export\nthe monthly report ' }] },
      ...codeRest(['C0002', 'C0003']),
    ]);

    expect(await run(runDir, file)).toMatchObject({ ok: true, passed: true });
  });

  it.each([
    ['unknown-theme', { theme: 'T09', excerpt: INVOICE_EXCERPT }],
    ['not-verbatim', { theme: 'T01', excerpt: 'my invoice is completely wrong' }],
    ['not-verbatim', { theme: 'T01', excerpt: 'wrong total. I also cannot' }],
    ['not-verbatim', { theme: 'T01', excerpt: 'I will look into the invoice' }],
    ['excerpt-length', { theme: 'T01', excerpt: 'wrong total' }],
    ['excerpt-length', { theme: 'T01', excerpt: 'x'.repeat(301) }],
  ])('refuses %s for %j, naming the conversation and the theme', async (reason, coding) => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, [{ id: 'C0001', themes: [coding] }, ...codeRest(['C0002', 'C0003'])]);

    const result = await run(runDir, file);

    expect(result).toMatchObject({ ok: true, passed: false });
    expect(result['refusals']).toContainEqual({ reason, conversation: 'C0001', theme: coding.theme });
    expect(JSON.stringify(result)).not.toContain(coding.excerpt.slice(0, 12));
  });

  it('refuses an excerpt that matches a personal-data class with its class', async () => {
    const text = 'Please call me back at +1 415 555 0134 about my invoice.';
    const runDir = await makeCodingRun([
      buildConversationLine(1, {
        messages: [{ role: 'customer', at: '2026-03-10T09:00:00.000Z', text }],
      }),
    ]);
    const file = writeCodings(runDir, 'first', 1, [{ id: 'C0001', themes: [{ theme: 'T01', excerpt: text }] }]);

    const result = await run(runDir, file);

    expect(result['refusals']).toEqual([
      { reason: 'personal-data', conversation: 'C0001', theme: 'T01', class: 'phone' },
    ]);
    expect(JSON.stringify(result)).not.toContain('555');
  });

  it('refuses a repeated theme, a conversation outside the batch, a missing member, and another codebook version', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(
      runDir,
      'first',
      1,
      [
        {
          id: 'C0001',
          themes: [
            { theme: 'T01', excerpt: INVOICE_EXCERPT },
            { theme: 'T01', excerpt: INVOICE_EXCERPT },
          ],
        },
        { id: 'C0002', themes: [] },
        { id: 'C0002', themes: [] },
        { id: 'C0009', themes: [] },
      ],
      2,
    );

    expect((await run(runDir, file))['refusals']).toEqual([
      { reason: 'codebook-version', conversation: null, theme: null },
      { reason: 'duplicate-theme', conversation: 'C0001', theme: 'T01' },
      { reason: 'duplicate-conversation', conversation: 'C0002', theme: null },
      { reason: 'unknown-conversation', conversation: 'C0009', theme: null },
      { reason: 'missing-conversation', conversation: 'C0003', theme: null },
    ]);
  });

  it('refuses a theme on a conversation that is not a customer conversation', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, [
      { id: 'C0001', customerConversation: false, themes: [{ theme: 'T01', excerpt: INVOICE_EXCERPT }] },
      { id: 'C0002', customerConversation: false, themes: [] },
      ...codeRest(['C0003']),
    ]);

    expect((await run(runDir, file))['refusals']).toEqual([
      { reason: 'theme-on-non-customer', conversation: 'C0001', theme: null },
    ]);
  });

  it('checks an excerpt against the batch file, which is the only text that the coder read', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const batchPath = getBatchPath(runDir, SOURCE_ID, 'first', 1);
    writeFileSync(batchPath, readFileSync(batchPath, 'utf8').replaceAll('wrong total', 'wrong total and tax'));
    const file = writeCodings(runDir, 'first', 1, [
      { id: 'C0001', themes: [{ theme: 'T01', excerpt: 'wrong total and tax' }] },
      ...codeRest(['C0002', 'C0003']),
    ]);

    expect(await run(runDir, file)).toMatchObject({ ok: true, passed: true });
  });

  it('refuses a file other than the codings path that the assignments imply with unknown-codings-file', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const implied = writeCodings(runDir, 'first', 1, codeRest(IDS));
    const elsewhere = path.join(getCodingDir(runDir, SOURCE_ID), 'copy.codings.json');
    writeFileSync(elsewhere, readFileSync(implied));
    const unassigned = writeCodings(runDir, 'second', 7, codeRest(IDS));

    expect(await run(runDir, elsewhere)).toMatchObject({ ok: false, error: 'unknown-codings-file' });
    expect(await run(runDir, unassigned)).toMatchObject({ ok: false, error: 'unknown-codings-file' });
  });

  it('refuses with missing-batch when the batch file is absent', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, codeRest(IDS));
    rmSync(getBatchPath(runDir, SOURCE_ID, 'first', 1));

    expect(await run(runDir, file)).toMatchObject({ ok: false, error: 'missing-batch' });
  });

  it('refuses a codings file that fails its schema with invalid-input', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, codeRest(IDS));
    writeFileSync(file, JSON.stringify({ coder: 'third', batch: 1, codebookVersion: 1, conversations: [] }));

    expect(await run(runDir, file)).toMatchObject({ ok: false, error: 'invalid-input' });
  });

  it('refuses with stale-assignments after conversations.jsonl changes', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const file = writeCodings(runDir, 'first', 1, codeRest(IDS));
    appendFileSync(path.join(getFileSourceDir(runDir, SOURCE_ID), 'conversations.jsonl'), '\n');

    expect(await run(runDir, file)).toMatchObject({ ok: false, error: 'stale-assignments' });
  });
});

// region | Helpers

/** Returns codings without a theme for those conversations. */
function codeRest(ids: readonly string[]) {
  return ids.map((id) => ({ id, themes: [] }));
}

/** Runs `check-codings` on a codings file of the prepared source. */
async function run(runDir: string, file: string) {
  return runCli(['check-codings', '--run-dir', runDir, '--source', SOURCE_ID, '--file', file], CONTEXT);
}

// endregion | Helpers

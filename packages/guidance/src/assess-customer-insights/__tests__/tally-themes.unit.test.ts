import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { ThemesSchema } from '../coding-schemas.ts';
import { ConversationLineSchema } from '../conversation-schemas.ts';
import { getCodingDir, getFileSourceDir, writeJsonFile } from '../run-files.ts';
import { computeKappa } from '../tally-themes.ts';
import {
  buildCodebook,
  EXPORT_EXCERPT,
  INVOICE_EXCERPT,
  makeCodingRun,
  writeCodings,
} from '../test-utils/coding-fixture.ts';
import { buildConversationLines, SOURCE_ID } from '../test-utils/prepared-source.ts';

const NOW = new Date('2026-12-22T00:00:00.000Z');
const CONTEXT = { root: '/', now: () => NOW };
const INVOICE = { theme: 'T01', excerpt: INVOICE_EXCERPT };
const EXPORT = { theme: 'T02', excerpt: EXPORT_EXCERPT };

describe('tally-themes', () => {
  it('counts the first coder’s customer conversations per theme beside the sample, and states the agreement', async () => {
    const runDir = await makeCodingRun(buildConversationLines(5));
    writeCodings(runDir, 'first', 1, [
      { id: 'C0001', themes: [INVOICE, EXPORT] },
      { id: 'C0002', themes: [INVOICE] },
      { id: 'C0003', themes: [] },
      { id: 'C0004', themes: [EXPORT] },
      { id: 'C0005', customerConversation: false, themes: [] },
    ]);
    writeCodings(runDir, 'second', 1, [
      { id: 'C0001', themes: [INVOICE] },
      { id: 'C0002', themes: [INVOICE] },
      { id: 'C0003', themes: [EXPORT] },
      { id: 'C0004', themes: [EXPORT] },
      { id: 'C0005', themes: [] },
    ]);

    const result = await run(runDir);

    const themesPath = path.join(getFileSourceDir(runDir, SOURCE_ID), 'themes.json');
    expect(result).toEqual({
      ok: true,
      path: themesPath,
      coded: 5,
      notCustomer: 1,
      customerConversations: 4,
      withoutTheme: 1,
      themes: 3,
      sharedSize: 5,
      sharedInRevision: 0,
      themeBase: 4,
    });
    expect(JSON.stringify(result)).not.toContain(INVOICE_EXCERPT);
    const themes = ThemesSchema.parse(JSON.parse(readFileSync(themesPath, 'utf8')));
    expect(themes).toMatchObject({
      source: SOURCE_ID,
      codebookVersion: 1,
      population: 5,
      sample: { size: 5, method: 'whole' },
      talliedAt: NOW.toISOString(),
    });
    expect(
      themes.themes.map((theme) => [theme.id, theme.kind, theme.area, theme.conversations, theme.percentOfCustomer]),
    ).toEqual([
      ['T01', 'problem', 'billing', 2, 50],
      ['T02', 'task', 'reports', 2, 50],
      ['T03', 'request', null, 0, 0],
    ]);
    expect(themes.themes[0]?.excerpts).toEqual([
      { conversation: 'C0001', text: INVOICE_EXCERPT },
      { conversation: 'C0002', text: INVOICE_EXCERPT },
    ]);
    // Only the first coder judges C0005 not a customer conversation: observed 0.8, expected (4·5 + 1·0)/25, kappa 0.
    expect(themes.agreement.customerConversation).toEqual({
      both: 4,
      firstOnly: 0,
      secondOnly: 1,
      neither: 0,
      percentAgreement: 80,
      kappa: 0,
    });
    // The themes are measured over C0001 to C0004, which both coders judge customer conversations.
    // T01 agrees on all 4; T02 has both on C0004, first only on C0001, second only on C0003, neither on C0002.
    expect(themes.agreement.themes).toEqual([
      { id: 'T01', both: 2, firstOnly: 0, secondOnly: 0, neither: 2, percentAgreement: 100, kappa: 1 },
      { id: 'T02', both: 1, firstOnly: 1, secondOnly: 1, neither: 1, percentAgreement: 50, kappa: 0 },
      { id: 'T03', both: 0, firstOnly: 0, secondOnly: 0, neither: 4, percentAgreement: 100, kappa: null },
    ]);
    // Overall n = 12, observed = 10/12, expected = (4·4 + 8·8)/144, kappa = 0.625.
    expect(themes.agreement).toMatchObject({
      sharedSize: 5,
      sharedExcludesPilot: false,
      sharedInRevision: 0,
      themeBase: 4,
      overall: { both: 3, firstOnly: 1, secondOnly: 1, neither: 7, percentAgreement: 83.3, kappa: 0.625 },
    });
  });

  it('keeps at most 10 excerpts per theme, the same ones on every run', async () => {
    const runDir = await makeCodingRun(buildConversationLines(14), '--shared-size', '2');
    const all = buildConversationLines(14).map((line) => ({ id: line.id, themes: [INVOICE] }));
    writeCodings(runDir, 'first', 1, all);
    const sharedIds = readSharedIds(runDir);
    writeCodings(
      runDir,
      'second',
      1,
      sharedIds.map((id) => ({ id, themes: [INVOICE] })),
    );

    await run(runDir);
    const before = readThemes(runDir).themes[0]?.excerpts;
    await run(runDir);

    expect(before).toHaveLength(10);
    expect(readThemes(runDir).themes[0]?.excerpts).toEqual(before);
    expect(readThemes(runDir).themes[0]?.conversations).toBe(14);
  });

  it('counts the shared conversations in the unthemed file of an earlier codebook version', async () => {
    const runDir = await makeCodingRun(buildConversationLines(6), '--shared-size', '3');
    const firstCodings = [
      { id: 'C0001', themes: [INVOICE] },
      ...codeNone(['C0002', 'C0003', 'C0004', 'C0005', 'C0006']),
    ];
    writeCodings(runDir, 'first', 1, firstCodings);
    const sharedIds = readSharedIds(runDir);
    writeCodings(runDir, 'second', 1, codeNone(sharedIds));
    await runCli(['collect-unthemed', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);

    expect(await run(runDir)).toMatchObject({ ok: true, sharedInRevision: 0 });

    writeJsonFile(path.join(getCodingDir(runDir, SOURCE_ID), 'codebook.json'), { ...buildCodebook(), version: 2 });
    writeCodings(runDir, 'first', 1, firstCodings, 2);
    writeCodings(runDir, 'second', 1, codeNone(sharedIds), 2);
    const unthemedShared = sharedIds.filter((id) => id !== 'C0001').length;

    expect(await run(runDir)).toMatchObject({ ok: true, sharedInRevision: unthemedShared });
    expect(readThemes(runDir).agreement.sharedInRevision).toBe(unthemedShared);
  });

  it('refuses with uncoded-batch, naming the batches, while a codings file is absent', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    writeCodings(runDir, 'first', 1, codeNone(['C0001', 'C0002', 'C0003']));

    expect(await run(runDir)).toMatchObject({
      ok: false,
      error: 'uncoded-batch',
      batches: [{ coder: 'second', batch: 1 }],
    });
    expect(existsSync(path.join(getFileSourceDir(runDir, SOURCE_ID), 'themes.json'))).toBe(false);
  });

  it('refuses with codings-refused, naming each file and its count, while a coding fails its check', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    const firstFile = writeCodings(runDir, 'first', 1, [
      { id: 'C0001', themes: [{ theme: 'T09', excerpt: INVOICE_EXCERPT }] },
      ...codeNone(['C0002', 'C0003']),
    ]);
    writeCodings(runDir, 'second', 1, codeNone(['C0001', 'C0002', 'C0003']));

    const result = await run(runDir);

    expect(result).toEqual({
      ok: false,
      error: 'codings-refused',
      message: expect.any(String),
      files: [{ file: firstFile, refusals: 1 }],
    });
    expect(JSON.stringify(result)).not.toContain(INVOICE_EXCERPT);
  });

  it('refuses a codings file that the assignments do not imply with unknown-codings-file', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    writeCodings(runDir, 'first', 1, codeNone(['C0001', 'C0002', 'C0003']));
    writeCodings(runDir, 'second', 1, codeNone(['C0001', 'C0002', 'C0003']));
    writeFileSync(path.join(getCodingDir(runDir, SOURCE_ID), 'first', 'batch-02.codings.json'), '{}');

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'unknown-codings-file' });
  });

  it('refuses with stale-assignments and leaves an earlier theme file in place after conversations.jsonl changes', async () => {
    const runDir = await makeCodingRun(buildConversationLines(3));
    writeCodings(runDir, 'first', 1, codeNone(['C0001', 'C0002', 'C0003']));
    writeCodings(runDir, 'second', 1, codeNone(['C0001', 'C0002', 'C0003']));
    await run(runDir);
    const themesPath = path.join(getFileSourceDir(runDir, SOURCE_ID), 'themes.json');
    const before = readFileSync(themesPath, 'utf8');
    appendFileSync(path.join(getFileSourceDir(runDir, SOURCE_ID), 'conversations.jsonl'), '\n');

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'stale-assignments' });
    expect(readFileSync(themesPath, 'utf8')).toBe(before);
  });
});

describe(computeKappa, () => {
  it('matches a hand-computed kappa', () => {
    // n = 50, observed = 35/50 = 0.7, expected = (25·30 + 25·20)/2500 = 0.5, kappa = 0.2/0.5 = 0.4.
    expect(computeKappa({ both: 20, firstOnly: 5, secondOnly: 10, neither: 15 })).toEqual({
      percentAgreement: 70,
      kappa: 0.4,
    });
  });

  it('returns null agreement over no decisions', () => {
    expect(computeKappa({ both: 0, firstOnly: 0, secondOnly: 0, neither: 0 })).toEqual({
      percentAgreement: null,
      kappa: null,
    });
  });

  it('returns a null kappa when chance agreement is 1', () => {
    expect(computeKappa({ both: 6, firstOnly: 0, secondOnly: 0, neither: 0 })).toEqual({
      percentAgreement: 100,
      kappa: null,
    });
  });
});

// region | Helpers

/** Returns codings without a theme for those conversations. */
function codeNone(ids: readonly string[]) {
  return ids.map((id) => ({ id, themes: [] }));
}

/** Returns the conversation IDs of the shared subset that `plan-coding` assigned to the second coder. */
function readSharedIds(runDir: string): string[] {
  const file = path.join(getCodingDir(runDir, SOURCE_ID), 'second', 'batch-01.jsonl');
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => ConversationLineSchema.parse(JSON.parse(line)).id);
}

/** Reads the source's theme file. */
function readThemes(runDir: string) {
  return ThemesSchema.parse(
    JSON.parse(readFileSync(path.join(getFileSourceDir(runDir, SOURCE_ID), 'themes.json'), 'utf8')),
  );
}

/** Runs `tally-themes` on the prepared source. */
async function run(runDir: string) {
  return runCli(['tally-themes', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);
}

// endregion | Helpers

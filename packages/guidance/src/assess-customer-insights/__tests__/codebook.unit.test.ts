import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { getCodingDir, writeJsonFile } from '../run-files.ts';
import { buildCodebook, makeCodingRun } from '../test-utils/coding-fixture.ts';
import { buildConversationLines, SOURCE_ID } from '../test-utils/prepared-source.ts';

const CONTEXT = { root: '/', now: () => new Date('2026-12-22T00:00:00.000Z') };

describe('check-codebook', () => {
  it('reports the path, the version, and the count of themes of a codebook whose areas are listed or null', async () => {
    const runDir = await makeCodingRun(buildConversationLines(5));

    expect(await run(runDir)).toEqual({
      ok: true,
      path: getCodebookPath(runDir),
      version: 1,
      themes: 3,
    });
  });

  it('refuses a theme whose area is not a feature area of inputs.md with unknown-area', async () => {
    const runDir = await makeCodingRun(buildConversationLines(5));
    const codebook = buildCodebook();
    writeJsonFile(getCodebookPath(runDir), {
      ...codebook,
      themes: codebook.themes.map((theme) => (theme.id === 'T02' ? { ...theme, area: 'onboarding' } : theme)),
    });

    expect(await run(runDir)).toMatchObject({
      ok: false,
      error: 'unknown-area',
      message: expect.stringContaining('T02'),
    });
  });

  it('refuses with missing-codebook before the codebook is drafted', async () => {
    const runDir = await makeCodingRun(buildConversationLines(5));
    rmSync(getCodebookPath(runDir));

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'missing-codebook' });
  });

  it('refuses a codebook that fails its schema with invalid-input', async () => {
    const runDir = await makeCodingRun(buildConversationLines(5));
    writeFileSync(getCodebookPath(runDir), JSON.stringify({ version: 1, themes: [] }));

    expect(await run(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
  });
});

// region | Helpers

/** Returns the path of the prepared source's codebook. */
function getCodebookPath(runDir: string): string {
  return path.join(getCodingDir(runDir, SOURCE_ID), 'codebook.json');
}

/** Runs `check-codebook` on the prepared source. */
async function run(runDir: string) {
  return runCli(['check-codebook', '--run-dir', runDir, '--source', SOURCE_ID], CONTEXT);
}

// endregion | Helpers

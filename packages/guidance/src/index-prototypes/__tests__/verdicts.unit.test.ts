import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runIndexPrototypes } from '../cli.ts';
import type { Verdict } from '../types.ts';

const NOW = new Date('2026-12-06T22:00:00.000Z');

const EARLY = '2026-12-06T22:10:00.000Z';

const LATE = '2026-12-06T22:20:00.000Z';

describe('record-verdicts', () => {
  it('merges documents into the verdict file, keeping the later updatedAt per slug', async () => {
    const setDir = await makeSetDir(['a', 'b', 'c']);
    await recordVerdicts(setDir, {
      a: verdict({ rank: 1, updatedAt: LATE }),
      b: verdict({ rank: 2, updatedAt: EARLY }),
    });

    const result = await recordVerdicts(setDir, {
      a: verdict({ rank: 3, updatedAt: EARLY }),
      b: verdict({ rank: 4, updatedAt: LATE }),
      c: verdict({ rejected: true, updatedAt: EARLY }),
    });

    expect(result).toEqual({
      ok: true,
      command: 'record-verdicts',
      path: path.join(setDir, 'verdicts.json'),
      recorded: ['a', 'b', 'c'],
      stale: [],
    });
    expect(await readVerdictsFile(setDir)).toEqual({
      a: verdict({ rank: 1, updatedAt: LATE }),
      b: verdict({ rank: 4, updatedAt: LATE }),
      c: verdict({ rejected: true, updatedAt: EARLY }),
    });
    expect((await readdir(setDir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('takes the incoming document when the two updatedAt values are equal', async () => {
    const setDir = await makeSetDir(['a']);
    await recordVerdicts(setDir, { a: verdict({ rank: 1, updatedAt: EARLY }) });

    await recordVerdicts(setDir, { a: verdict({ rank: 2, updatedAt: EARLY }) });

    expect(await readVerdictsFile(setDir)).toEqual({ a: verdict({ rank: 2, updatedAt: EARLY }) });
  });

  it('stores a slug that is not in the manifest and reports it as stale', async () => {
    const setDir = await makeSetDir(['a']);

    const result = await recordVerdicts(setDir, { gone: verdict({}), a: verdict({}) });

    expect(result).toMatchObject({ ok: true, recorded: ['gone', 'a'], stale: ['gone'] });
    expect(await readVerdictsFile(setDir)).toHaveProperty('gone');
  });

  it.each<[string, unknown, RegExp]>([
    ['a document that is not an object', { a: 'winner' }, /"a" must be an object/],
    ['a document without winner', { a: { rejected: false, rank: null, updatedAt: EARLY } }, /boolean "winner"/],
    ['a rank below 1', { a: { ...verdict({}), rank: 0 } }, /"rank" that is null or an integer of at least 1/],
    ['a rank that is not an integer', { a: { ...verdict({}), rank: 1.5 } }, /"rank"/],
    ['an updatedAt that is not a string', { a: { ...verdict({}), updatedAt: 1 } }, /string "updatedAt"/],
    ['a list rather than an object', [verdict({})], /object keyed by slug/],
  ])('refuses %s without writing', async (_case, content, message) => {
    const setDir = await makeSetDir(['a']);

    const result = await recordVerdicts(setDir, content);

    expect(result).toMatchObject({ ok: false, error: 'invalid-verdicts', message: expect.stringMatching(message) });
    await expect(readFile(path.join(setDir, 'verdicts.json'), 'utf8')).rejects.toThrow(/ENOENT/);
  });

  it('refuses an input file that does not exist', async () => {
    const setDir = await makeSetDir(['a']);

    const result = await runIndexPrototypes({
      argv: ['record-verdicts', '--set-dir', setDir, '--file', path.join(setDir, 'missing.json')],
      now: NOW,
    });

    expect(result).toMatchObject({ ok: false, error: 'verdicts-file-not-found' });
  });

  it('refuses a set without a manifest', async () => {
    const setDir = makeScratchDir('index-prototypes-verdicts-');

    await expect(recordVerdicts(setDir, { a: verdict({}) })).resolves.toMatchObject({
      ok: false,
      error: 'manifest-not-found',
    });
  });
});

describe('verdicts', () => {
  it('reports a set without a verdict file as undecided', async () => {
    const setDir = await makeSetDir(['a']);

    await expect(reportVerdicts(setDir)).resolves.toEqual({
      ok: true,
      command: 'verdicts',
      undecided: true,
      winner: null,
      ranking: [],
      rejected: [],
      stale: [],
    });
  });

  it('reports the winner, the ranking in ascending rank, and the rejections, by id and latest title', async () => {
    const setDir = await makeSetDir(['a', 'b', 'c', 'd']);
    await register(setDir, 'b', ['--title', 'Bold, revised']);
    await recordVerdicts(setDir, {
      a: verdict({ rank: 3 }),
      b: verdict({ rank: 1, winner: true }),
      c: verdict({ rejected: true, rank: 2 }),
      d: verdict({ rank: 2 }),
    });

    const result = await reportVerdicts(setDir);

    expect(result).toEqual({
      ok: true,
      command: 'verdicts',
      undecided: false,
      winner: { slug: 'b', id: '2.2', title: 'Bold, revised', rank: 1 },
      ranking: [
        { slug: 'd', id: '4.1', title: 'Prototype d', rank: 2 },
        { slug: 'a', id: '1.1', title: 'Prototype a', rank: 3 },
      ],
      rejected: [{ slug: 'c', id: '3.1', title: 'Prototype c', rank: 2 }],
      stale: [],
    });
  });

  it('resolves two winner claims to the later one', async () => {
    const setDir = await makeSetDir(['a', 'b']);
    await recordVerdicts(setDir, {
      a: verdict({ winner: true, updatedAt: LATE }),
      b: verdict({ winner: true, updatedAt: EARLY }),
    });

    await expect(reportVerdicts(setDir)).resolves.toMatchObject({ winner: { slug: 'a' } });
  });

  it('gives equal claims and equal ranks to the slug registered first', async () => {
    const setDir = await makeSetDir(['a', 'b', 'c', 'd']);
    await recordVerdicts(setDir, {
      d: verdict({ rank: 1 }),
      c: verdict({ rank: 1 }),
      b: verdict({ winner: true }),
      a: verdict({ winner: true }),
    });

    const result = await reportVerdicts(setDir);

    expect(result).toMatchObject({ winner: { slug: 'a' }, ranking: [{ slug: 'c' }, { slug: 'd' }] });
  });

  it('does not name a rejected prototype as the winner', async () => {
    const setDir = await makeSetDir(['a']);
    await recordVerdicts(setDir, { a: verdict({ winner: true, rejected: true }) });

    await expect(reportVerdicts(setDir)).resolves.toMatchObject({
      undecided: false,
      winner: null,
      rejected: [{ slug: 'a' }],
    });
  });

  it('reports stale slugs alphabetically and treats a store of only stale slugs as undecided', async () => {
    const setDir = await makeSetDir(['a']);
    await recordVerdicts(setDir, { zeta: verdict({ winner: true }), beta: verdict({ rank: 1 }) });

    await expect(reportVerdicts(setDir)).resolves.toMatchObject({
      undecided: true,
      winner: null,
      ranking: [],
      stale: ['beta', 'zeta'],
    });
  });

  it('refuses a stored verdict file that is not valid', async () => {
    const setDir = await makeSetDir(['a']);
    await writeFile(path.join(setDir, 'verdicts.json'), JSON.stringify({ a: { rank: 1 } }), 'utf8');

    await expect(reportVerdicts(setDir)).resolves.toMatchObject({ ok: false, error: 'invalid-verdicts' });
  });

  it('refuses a set without a manifest', async () => {
    await expect(reportVerdicts(makeScratchDir('index-prototypes-verdicts-'))).resolves.toMatchObject({
      ok: false,
      error: 'manifest-not-found',
    });
  });
});

// region | Helpers

/** Creates a set directory and registers `slugs` in order, without URLs. */
async function makeSetDir(slugs: readonly string[]): Promise<string> {
  const setDir = makeScratchDir('index-prototypes-verdicts-');
  for (const [index, slug] of slugs.entries()) {
    await register(setDir, slug, index === 0 ? ['--set-title', 'Set'] : []);
  }
  return setDir;
}

/** Reads the set's verdict file as parsed JSON. */
async function readVerdictsFile(setDir: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(setDir, 'verdicts.json'), 'utf8'));
}

/** Writes `content` as a JSON file beside the set and runs `record-verdicts` on it. */
async function recordVerdicts(setDir: string, content: unknown) {
  const filePath = path.join(path.dirname(setDir), `${path.basename(setDir)}-input.json`);
  await writeFile(filePath, JSON.stringify(content), 'utf8');
  return runIndexPrototypes({ argv: ['record-verdicts', '--set-dir', setDir, '--file', filePath], now: NOW });
}

/** Registers `slug` with a fixed title, adding `extra` flags. */
async function register(setDir: string, slug: string, extra: string[]) {
  const result = await runIndexPrototypes({
    argv: ['register', '--set-dir', setDir, '--slug', slug, '--title', `Prototype ${slug}`, ...extra],
    now: NOW,
  });
  expect(result).toMatchObject({ ok: true });
  return result;
}

/** Runs `verdicts` on the set. */
async function reportVerdicts(setDir: string) {
  return runIndexPrototypes({ argv: ['verdicts', '--set-dir', setDir], now: NOW });
}

/** Builds a verdict, overriding the undecided defaults with `fields`. */
function verdict(fields: Partial<Verdict>): Verdict {
  return { rejected: false, rank: null, winner: false, updatedAt: EARLY, ...fields };
}

// endregion | Helpers

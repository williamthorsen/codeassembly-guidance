import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { BAND_EXAMPLE_DATA, BAND_START_MARKER, type BandData, parseBandData } from '../band.ts';
import { runIndexPrototypes } from '../cli.ts';
import { writePrototypeSource } from '../test-utils/write-prototype-source.ts';

const NOW = new Date('2026-10-03T01:19:36.000Z');

describe('demo band commands', () => {
  it('prints example data that the schema accepts, with the hooks skeleton', async () => {
    const result = await runIndexPrototypes({ argv: ['band-example'], now: NOW });

    expect(result).toMatchObject({ ok: true, command: 'band-example', data: BAND_EXAMPLE_DATA });
    expect(parseBandData(BAND_EXAMPLE_DATA).ok).toBe(true);
    expect(result.ok && 'hooks' in result ? result.hooks : '').toContain('step(index, { instant })');
  });

  it('writes a band into a page, which register then accepts', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writePrototypeSource(page, 'Set - 1.1 Prototype a', null);
    const dataPath = await writeBandData(setDir, { id: '1.1', title: 'Prototype a', lens: 'A lens' });

    const written = await runBandCommand(dataPath, page);
    const registered = await register(setDir, 'a', NOW, ['--set-title', 'Set', '--source', page]);

    expect(written).toEqual({ ok: true, command: 'band', page });
    expect(registered).toMatchObject({ ok: true, entry: { version: 1 } });
  });

  it('replaces the band when run again', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writePrototypeSource(page, 'Set - 1.1 Prototype a');

    await runBandCommand(await writeBandData(setDir, { id: '1.1', title: 'Prototype a', lens: 'Second' }), page);

    const html = await readFile(page, 'utf8');
    expect(html.split(BAND_START_MARKER)).toHaveLength(2);
    expect(html).toContain('<p>Second</p>');
  });

  it('returns the data embedded in a page', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writePrototypeSource(page, 'Set - 1.1 Prototype a', { id: '1.1', title: 'Prototype a', api: ['`GET /a`'] });

    await expect(runIndexPrototypes({ argv: ['band-data', '--page', page], now: NOW })).resolves.toEqual({
      ok: true,
      command: 'band-data',
      data: { id: '1.1', title: 'Prototype a', api: ['`GET /a`'] },
    });
  });

  it('refuses invalid band data, naming the field, and leaves the page unchanged', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writePrototypeSource(page, 'Set - 1.1 Prototype a', null);
    const before = await readFile(page, 'utf8');

    const result = await runBandCommand(await writeBandData(setDir, { id: '1.1' }), page);

    expect(result).toMatchObject({ ok: false, error: 'invalid-band-data', message: expect.stringContaining('title') });
    await expect(readFile(page, 'utf8')).resolves.toBe(before);
  });

  it('refuses a page that keeps a hand-written data-demo band', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writeFile(page, '<title>Set - 1.1 Prototype a</title><body><aside data-demo>1.1 Old</aside></body>');

    const result = await runBandCommand(await writeBandData(setDir, { id: '1.1', title: 'Prototype a' }), page);

    expect(result).toMatchObject({ ok: false, error: 'legacy-band' });
  });

  it('refuses a page without a body tag', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writeFile(page, '<title>Set - 1.1 Prototype a</title>');

    const result = await runBandCommand(await writeBandData(setDir, { id: '1.1', title: 'Prototype a' }), page);

    expect(result).toMatchObject({ ok: false, error: 'missing-body' });
  });

  it('repairs a band whose embedded data is not JSON, leaving one block', async () => {
    const setDir = makeSetDir();
    const page = path.join(setDir, 'a-v1.html');
    await writePrototypeSource(page, 'Set - 1.1 Prototype a');
    await writeFile(page, corruptBandData(await readFile(page, 'utf8')));

    const result = await runBandCommand(await writeBandData(setDir, { id: '1.1', title: 'Prototype a' }), page);

    expect(result).toMatchObject({ ok: true, command: 'band' });
    expect((await readFile(page, 'utf8')).split(BAND_START_MARKER)).toHaveLength(2);
  });

  it.each([
    [
      'a page without a band',
      (html: string) => html.replace(/<!-- demo-band:start -->[\s\S]*<!-- demo-band:end -->/, ''),
      'band-missing',
    ],
    ['a band whose embedded data is not JSON', corruptBandData, 'band-mismatch'],
    ['an edited band', (html: string) => html.replace('Scene not started', 'Scene not begun'), 'band-mismatch'],
    [
      'a band that names another id',
      (html: string) =>
        html
          .replace('<span class="id">1.1 Prototype a', '<span class="id">1.2 Prototype a')
          .replace('"id":"1.1"', '"id":"1.2"'),
      'band-mismatch',
    ],
    [
      'a hand-written data-demo element beside the band',
      (html: string) => html.replace('<main>', '<aside data-demo>Old</aside><main>'),
      'legacy-band',
    ],
  ])('register refuses %s', async (_label, edit, error) => {
    const setDir = makeSetDir();
    const source = path.join(setDir, 'a-v1.html');
    await writePrototypeSource(source, 'Set - 1.1 Prototype a');
    await writeFile(source, edit(await readFile(source, 'utf8')));

    const result = await register(setDir, 'a', NOW, ['--set-title', 'Set', '--source', source]);

    expect(result).toMatchObject({ ok: false, error });
  });
});

// region | Helpers

/** Returns the page with its band's embedded data replaced by text that is not JSON. */
function corruptBandData(html: string): string {
  return html.replace(/(id="demo-band-data">)[^<]*/, '$1{');
}

/** Returns a new scratch set directory. */
function makeSetDir(): string {
  return makeScratchDir('index-prototypes-band-');
}

/** Registers version 1 of the prototype `slug` titled `Prototype {slug}`, with the extra flags given. */
function register(setDir: string, slug: string, now: Date, extra: string[]) {
  return runIndexPrototypes({
    argv: [
      'register',
      '--set-dir',
      setDir,
      '--slug',
      slug,
      '--title',
      `Prototype ${slug}`,
      '--url',
      'https://claude.ai/artifact/x',
      ...extra,
    ],
    now,
  });
}

/** Runs `band` with the data file and the page. */
function runBandCommand(dataPath: string, page: string) {
  return runIndexPrototypes({ argv: ['band', '--data', dataPath, '--page', page], now: NOW });
}

/** Writes band data as JSON into the set directory and returns its path. */
async function writeBandData(setDir: string, data: Partial<BandData>): Promise<string> {
  const dataPath = path.join(setDir, 'band.json');
  await writeFile(dataPath, JSON.stringify(data));
  return dataPath;
}

// endregion | Helpers

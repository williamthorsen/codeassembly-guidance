import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture, type KbStoreFixture } from '../../test-utils/create-kb-store-fixture.ts';
import { makeBodyStream } from '../../test-utils/make-body-stream.ts';
import { runAdd } from '../cli.ts';
import { NOW } from '../test-utils/now.ts';

const TODAY = '2026-05-24T14:35:00Z';
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];
const REFERENCE = 'deploy-notes--01JH5Z3V8Q9W2X4Y6Z8A0B2C4D';

/** The assertions root and the date fields that each layout writes. */
const LAYOUT_FIELDS: Record<StoreLayout, { root: string; created: string; verified: string }> = {
  legacy: { root: 'content/assertions', created: 'created', verified: 'last-verified' },
  memex: { root: 'records/assertions', created: 'created-at', verified: 'verified-at' },
};

describe.each(LAYOUTS)('runAdd against a %s store', (layout) => {
  const fields = LAYOUT_FIELDS[layout];

  it('writes an assertion under the assertions root that kb reads back as written', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });

    const result = await add(fixture, ['--title', 'Sample', '--folder', 'ops', '--diataxis', 'howto', '--tags', 'x']);

    expect(result).toMatchObject({
      ok: true,
      record: { title: 'Sample', createdAt: TODAY, updatedAt: TODAY, verifiedAt: TODAY, tags: ['x'] },
    });
    if (!result.ok || result.mode !== 'write') return;
    expect(result.path).toBe(join(fixture.root, result.record.path));
    expect(result.record.path.startsWith(`${fields.root}/ops/`)).toBe(true);
    const content = await readFile(result.path, 'utf8');
    expect(content).toContain(`\n${fields.created}: ${TODAY}\n`);
    expect(content).toContain(`\n${fields.verified}: ${TODAY}\n`);
    expect(await readStored(fixture, result.record.path)).toMatchObject({
      title: 'Sample',
      extra: { diataxis: 'howto' },
      body: 'The body.\n',
    });
  });

  it('declares the folder of the assertion in the taxonomy', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });
    await writeFile(join(fixture.root, '.kb', 'taxonomy.yaml'), 'domains:\n');

    const result = await add(fixture, ['--title', 'Sample', '--folder', 'ops/deploy']);

    expect(result).toMatchObject({ ok: true, placement: { domain: 'ops/deploy' } });
  });

  it('reports a folder that leaves the assertions root as invalid-args', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });

    for (const folder of ['../escape', 'assertions/tools']) {
      const result = await add(fixture, ['--title', 'Sample', '--folder', folder]);

      expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
    }
  });
});

describe('runAdd against a legacy store', () => {
  it('writes the sources as the strings that were given', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [] });

    const result = await add(fixture, ['--title', 'Sample', '--sources', 'https://e.com/a', '--sources', '#12']);

    if (!result.ok || result.mode !== 'write') throw new Error(JSON.stringify(result));
    expect(await readFile(result.path, 'utf8')).toContain("\nsources: [https://e.com/a, '#12']\n");
    expect(result.record.sources).toStrictEqual([{ url: 'https://e.com/a' }, { record: '#12' }]);
  });

  it('names the file after the title and refuses a title that the folder contains', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [] });

    const first = await add(fixture, ['--title', 'Sample']);
    const second = await add(fixture, ['--title', 'Sample']);

    expect(first).toMatchObject({ ok: true, record: { path: 'content/assertions/Sample.md' } });
    expect(second).toMatchObject({
      ok: false,
      error: 'collision',
      details: { existingPath: join(fixture.root, 'content', 'assertions', 'Sample.md') },
    });
  });

  it('refuses a title that cannot be a file name as invalid-title', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [] });

    for (const title of ['foo/bar', '..', ' ']) {
      expect(await add(fixture, ['--title', title])).toMatchObject({ ok: false, error: 'invalid-title' });
    }
  });
});

describe('runAdd against a memex store', () => {
  it('writes the sources in memex form', async () => {
    const fixture = await createKbStoreFixture({ layout: 'memex', records: [] });

    const result = await add(fixture, [
      '--title',
      'Sample',
      '--sources',
      'https://e.com/a',
      '--sources',
      `[[${REFERENCE}]]`,
      '--sources',
      '#12',
    ]);

    if (!result.ok || result.mode !== 'write') throw new Error(JSON.stringify(result));
    const expected = [{ url: 'https://e.com/a' }, { record: REFERENCE }, { ref: '#12' }];
    expect(result.record.sources).toStrictEqual(expected);
    expect((await readStored(fixture, result.record.path))?.sources).toStrictEqual(expected);
  });

  it('names the file after the slug and the id, so that two assertions may share a title', async () => {
    const fixture = await createKbStoreFixture({ layout: 'memex', records: [] });

    const first = await add(fixture, ['--title', 'Sample note']);
    const second = await add(fixture, ['--title', 'Sample note']);

    if (!first.ok || first.mode !== 'write' || !second.ok || second.mode !== 'write') {
      throw new Error(JSON.stringify({ first, second }));
    }
    expect(basename(first.path)).toMatch(/^sample-note--[0-9A-HJKMNP-TV-Z]{26}\.md$/);
    expect(second.path).not.toBe(first.path);
  });
});

// region | Helpers

/** Runs the helper from the fixture's root, with a fixed body. */
async function add(fixture: KbStoreFixture, argv: string[]): ReturnType<typeof runAdd> {
  return runAdd({
    argv,
    stdin: makeBodyStream('The body.\n'),
    startDir: fixture.root,
    now: NOW,
    home: fixture.root,
  });
}

/** Reads the assertion at a store-relative path through `kb`'s reader. */
async function readStored(fixture: KbStoreFixture, path: string) {
  const reader = await openKbStore({ root: fixture.root });
  const { records } = await reader.listAssertions();
  return records.find((record) => record.path === path);
}

// endregion | Helpers

import { readFile } from 'node:fs/promises';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import {
  createKbStoreFixture,
  type KbFixtureRecord,
  type KbStoreFixture,
} from '../../test-utils/create-kb-store-fixture.ts';
import { makeBodyStream } from '../../test-utils/make-body-stream.ts';
import { runEdit } from '../cli.ts';

const NOW = new Date('2026-05-24T14:35:00Z');
const TODAY = '2026-05-24T14:35:00Z';
const CREATED = '2026-05-01T08:17:23Z';
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

/** The store fields that each layout names for the domain model's timestamps. */
const FIELD_NAMES: Record<StoreLayout, { updated: string; verified: string }> = {
  legacy: { updated: 'updated', verified: 'last-verified' },
  memex: { updated: 'updated-at', verified: 'verified-at' },
};

const RECORDS: readonly KbFixtureRecord[] = [
  {
    key: 'sample',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Sample',
      createdAt: CREATED,
      updatedAt: CREATED,
      tags: ['sample'],
      addressedBy: [],
      extra: { diataxis: 'howto' },
      body: 'Original body.\n',
    },
  },
  {
    key: 'other',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Other',
      createdAt: CREATED,
      updatedAt: CREATED,
      tags: ['other'],
      addressedBy: ['#1'],
      extra: {},
      body: 'Other body.\n',
    },
  },
];

describe.each(LAYOUTS)('runEdit against a %s store', (layout) => {
  const names = FIELD_NAMES[layout];

  it('bumps updatedAt and writes the store field of the layout', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const path = requirePath(fixture, 'sample');

    const result = await edit(fixture, [path, '--bump-updated']);

    expect(result).toMatchObject({ ok: true, operation: 'bump-updated', path, record: { updatedAt: TODAY } });
    expect(await readFile(path, 'utf8')).toContain(`\n${names.updated}: ${TODAY}\n`);
    expect(await readStored(fixture, path)).toMatchObject({ title: 'Sample', updatedAt: TODAY, createdAt: CREATED });
  });

  it('sets verifiedAt without bumping updatedAt', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const path = requirePath(fixture, 'sample');

    const result = await edit(fixture, [path, '--verify']);

    expect(result).toMatchObject({ ok: true, record: { verifiedAt: TODAY, updatedAt: CREATED } });
    expect(await readFile(path, 'utf8')).toContain(`\n${names.verified}: ${TODAY}\n`);
    expect(await readStored(fixture, path)).toMatchObject({ verifiedAt: TODAY, updatedAt: CREATED });
  });

  it('replaces the tags without bumping updatedAt', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const path = requirePath(fixture, 'sample');

    const result = await edit(fixture, [path, '--retag', 'one,two']);

    expect(result).toMatchObject({ ok: true, canonicalTags: ['one', 'two'], record: { tags: ['one', 'two'] } });
    expect(await readStored(fixture, path)).toMatchObject({ tags: ['one', 'two'], updatedAt: CREATED });
  });

  it('appends stdin to the body and bumps updatedAt, keeping the other fields', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const path = requirePath(fixture, 'sample');

    const result = await edit(fixture, [path, '--append'], 'Added paragraph.\n');

    expect(result).toMatchObject({ ok: true, record: { updatedAt: TODAY } });
    expect(await readStored(fixture, path)).toMatchObject({
      body: 'Original body.\n\nAdded paragraph.\n',
      updatedAt: TODAY,
      tags: ['sample'],
      extra: { diataxis: 'howto' },
    });
  });

  it('appends a reference to the addressedBy list of each target', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const sample = requirePath(fixture, 'sample');
    const other = requirePath(fixture, 'other');

    const result = await edit(fixture, [sample, other, '--add-addressed-by', '#7']);

    expect(result.ok && result.operation === 'add-addressed-by' && result.results.map((entry) => entry.ok)).toEqual([
      true,
      true,
    ]);
    expect(await readStored(fixture, sample)).toMatchObject({ addressedBy: ['#7'], updatedAt: TODAY });
    expect(await readStored(fixture, other)).toMatchObject({ addressedBy: ['#1', '#7'], updatedAt: TODAY });
  });
});

// region | Helpers

/** Runs the helper against a fixture store, with the store as its start directory and home. */
function edit(fixture: KbStoreFixture, argv: readonly string[], stdin = '') {
  return runEdit({ argv, stdin: makeBodyStream(stdin), startDir: fixture.root, now: NOW, home: fixture.root });
}

/** Reads the record at an absolute path back through `kb`'s reader. */
async function readStored(fixture: KbStoreFixture, path: string) {
  const reader = await openKbStore({ root: fixture.root });
  const { records } = await reader.listAssertions();
  const record = records.find((candidate) => `${fixture.root}/${candidate.path}` === path);
  if (record === undefined) throw new Error(`the reader does not list ${path}`);
  return record;
}

/** Returns the fixture path recorded under `key`, throwing when the fixture does not contain it. */
function requirePath(fixture: KbStoreFixture, key: string): string {
  const path = fixture.paths.get(key);
  if (path === undefined) throw new Error(`fixture does not contain "${key}"`);
  return path;
}

// endregion | Helpers

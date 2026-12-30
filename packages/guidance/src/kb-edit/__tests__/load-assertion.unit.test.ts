import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { describe, expect, it } from 'vitest';

import {
  createKbStoreFixture,
  type KbFixtureRecord,
  writeUnmappableAssertion,
} from '../../test-utils/create-kb-store-fixture.ts';
import { loadAssertion } from '../load-assertion.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const RECORDS: readonly KbFixtureRecord[] = [
  {
    key: 'sample',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Sample',
      createdAt: '2026-05-01T08:17:23Z',
      updatedAt: '2026-05-01T08:17:23Z',
      tags: ['sample'],
      addressedBy: [],
      extra: {},
      body: 'Original body.\n',
    },
  },
];

describe.each(LAYOUTS)('loadAssertion in a %s store', (layout) => {
  it('returns the record that the reader lists at the note path', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const notePath = requirePath(fixture.paths, 'sample');

    const outcome = await loadAssertion({ root: fixture.root, notePath });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.record.title).toBe('Sample');
    expect(join(fixture.root, outcome.record.path)).toBe(notePath);
  });

  it('returns note-parse for a record file that the reader cannot map', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const broken = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const outcome = await loadAssertion({ root: fixture.root, notePath: broken });

    expect(outcome).toMatchObject({ ok: false, reason: 'note-parse', path: broken });
  });

  it('returns note-not-found for a path that the reader does not list', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const missing = join(fixture.root, 'absent.md');

    const outcome = await loadAssertion({ root: fixture.root, notePath: missing });

    expect(outcome).toEqual({ ok: false, reason: 'note-not-found', path: missing });
  });
});

// region | Helpers

/** Returns the fixture path recorded under `key`, throwing when the fixture does not contain it. */
function requirePath(paths: ReadonlyMap<string, string>, key: string): string {
  const path = paths.get(key);
  if (path === undefined) throw new Error(`fixture does not contain "${key}"`);
  return path;
}

// endregion | Helpers

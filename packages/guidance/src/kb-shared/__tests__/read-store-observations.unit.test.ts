import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { NewObservation } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture, type KbFixtureRecord } from '../../test-utils/create-kb-store-fixture.ts';
import { readStoreObservations } from '../read-store-observations.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const OLDER_ID = '01JA0000000000000000000000';
const NEWER_ID = '01JB0000000000000000000000';

// Written newest first, so that the result's order comes from the read rather than from the writes.
const RECORDS: readonly KbFixtureRecord[] = [
  { key: 'newer', kind: 'observation', observation: buildObservation(NEWER_ID) },
  { key: 'older', kind: 'observation', observation: buildObservation(OLDER_ID) },
];

describe.each(LAYOUTS)('readStoreObservations in a %s store', (layout) => {
  it('returns every observation in id order', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });

    const { observations, problems } = await readStoreObservations({ storePath: fixture.root });

    expect(observations.map((observation) => observation.id)).toStrictEqual([OLDER_ID, NEWER_ID]);
    expect(problems).toStrictEqual([]);
  });

  it('returns an empty list for a store without observations', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });

    const { observations, problems } = await readStoreObservations({ storePath: fixture.root });

    expect(observations).toStrictEqual([]);
    expect(problems).toStrictEqual([]);
  });
});

describe('readStoreObservations in a legacy store', () => {
  it('reports a record file that does not parse by its absolute path', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: RECORDS });
    const brokenPath = join(fixture.root, 'content', 'events', 'broken.md');
    await writeFile(brokenPath, '---\nrecordType: event\n---\n');

    const { observations, problems } = await readStoreObservations({ storePath: fixture.root });

    expect(observations).toHaveLength(2);
    expect(problems.map((problem) => problem.path)).toStrictEqual([brokenPath]);
    expect(problems[0]?.errors.length).toBeGreaterThan(0);
  });
});

// region | Helpers

/** Builds a feedback observation with the given id. */
function buildObservation(id: string): NewObservation {
  return {
    id,
    createdAt: '2026-01-01T00:00:00Z',
    title: `Observation ${id}`,
    cwd: '/tmp',
    tags: ['feedback'],
    addressedBy: [],
    extra: {},
    body: 'Body.\n',
  };
}

// endregion | Helpers

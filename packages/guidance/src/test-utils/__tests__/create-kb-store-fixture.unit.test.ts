import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture, type KbFixtureRecord, writeUnmappableAssertion } from '../create-kb-store-fixture.ts';

const RECORDS: readonly KbFixtureRecord[] = [
  {
    key: 'streams',
    kind: 'assertion',
    folder: 'node',
    assertion: {
      title: 'Working with streams',
      createdAt: '2026-04-01',
      updatedAt: '2026-04-02',
      verifiedAt: '2026-04-15',
      tags: ['node', 'streams'],
      addressedBy: [],
      extra: { diataxis: 'explanation' },
      body: 'Streams apply backpressure.\n',
    },
  },
  {
    key: 'streams-v2',
    kind: 'assertion',
    folder: 'node',
    supersedes: 'streams',
    assertion: {
      title: 'Working with streams, revised',
      createdAt: '2026-04-20',
      updatedAt: '2026-04-20',
      tags: ['node', 'streams'],
      addressedBy: [],
      extra: {},
      body: 'Streams apply backpressure through highWaterMark.\n',
    },
  },
  {
    key: 'event',
    kind: 'observation',
    observation: {
      id: '01HZCEVENTAAAAAAAAAAAAAAAA',
      createdAt: '2026-04-10T12:00:00Z',
      title: 'A stream stalled under load',
      cwd: '/work/app',
      tags: ['streams'],
      addressedBy: ['#12'],
      impact: 'high',
      extra: { repo: 'owner/app' },
      body: 'The pipeline stalled.\n',
    },
  },
];

describe(createKbStoreFixture, () => {
  it('writes one specification into either layout, which the reader reads back alike', async () => {
    const legacy = await readBack(await createKbStoreFixture({ layout: 'legacy', records: RECORDS }));
    const memex = await readBack(await createKbStoreFixture({ layout: 'memex', records: RECORDS }));

    expect(legacy.layout).toBe('legacy');
    expect(memex.layout).toBe('memex');
    expect(memex.assertions).toEqual(legacy.assertions);
    expect(memex.observations).toEqual(legacy.observations);
    expect(legacy.assertions.map((assertion) => assertion.title)).toEqual([
      'Working with streams',
      'Working with streams, revised',
    ]);
  });

  it('maps each key to the absolute path of the record written for it', async () => {
    const fixture = await createKbStoreFixture({ layout: 'memex', records: RECORDS });
    const reader = await openKbStore({ root: fixture.root });
    const { records } = await reader.listAssertions();

    expect(records.map((record) => `${fixture.root}/${record.path}`)).toContain(fixture.paths.get('streams-v2'));
  });

  it('records supersession in the form of each layout', async () => {
    const legacy = await createKbStoreFixture({ layout: 'legacy', records: RECORDS });
    const memex = await createKbStoreFixture({ layout: 'memex', records: RECORDS });

    const legacyOld = await findAssertion(legacy.root, 'Working with streams');
    const memexNew = await findAssertion(memex.root, 'Working with streams, revised');

    expect(legacyOld?.extra['superseded-by']).toMatch(/^content\/assertions\/node\/.+\.md$/);
    expect(memexNew?.supersedes).toMatch(/^working-with-streams--[0-9A-Z]{26}$/);
  });

  it('writes an assertion file that the legacy reader reports as a problem', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [] });
    const path = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const { problems } = await (await openKbStore({ root: fixture.root })).listAssertions();

    expect(problems.map((problem) => `${fixture.root}/${problem.path}`)).toEqual([path]);
  });
});

// region | Helpers

/** Returns the assertion of the store at `root` whose title is `title`. */
async function findAssertion(root: string, title: string) {
  const { records } = await (await openKbStore({ root })).listAssertions();
  return records.find((record) => record.title === title);
}

/** Reads a fixture back, keeping the fields that do not depend on the layout. */
async function readBack(fixture: { root: string }) {
  const reader = await openKbStore({ root: fixture.root });
  const assertions = (await reader.listAssertions()).records
    .map(({ title, tags, body, verifiedAt, extra }) => ({ title, tags, body, verifiedAt, diataxis: extra['diataxis'] }))
    .toSorted((left, right) => left.title.localeCompare(right.title));
  const observations = (await reader.listObservations()).records.map(
    ({ id, title, tags, body, createdAt, impact, addressedBy, extra }) => ({
      id,
      title,
      tags,
      body,
      createdAt,
      impact,
      addressedBy,
      repo: extra['repo'],
    }),
  );
  return { layout: reader.layout, assertions, observations };
}

// endregion | Helpers

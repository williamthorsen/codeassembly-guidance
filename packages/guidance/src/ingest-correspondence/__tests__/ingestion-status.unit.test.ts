import { basename } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { writeSource } from '@williamthorsen/kb/sources';
import { createAssertion, type KbAssertionSource } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import {
  createKbStoreFixture,
  type KbStoreFixture,
  writeUnmappableAssertion,
} from '../../test-utils/create-kb-store-fixture.ts';
import { EXPECTED_ASSERTIONS_FIELD, readIngestionStatus } from '../ingestion-status.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const MESSAGE_ID = 'email:<message-1@example.com>';
const OTHER_ID = 'email:<message-2@example.com>';

describe.each(LAYOUTS)('readIngestionStatus in a %s store', (layout) => {
  it('reports a message that the store does not contain as new', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });

    const result = await readIngestionStatus({ storePath: fixture.root, externalIds: [MESSAGE_ID] });

    expect(result).toEqual({ statuses: [{ externalId: MESSAGE_ID, status: 'new' }], problems: [] });
  });

  it('reports a source record that no assertion cites as uncited', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });
    await storeSource(fixture, MESSAGE_ID, 1);

    const { statuses } = await readIngestionStatus({ storePath: fixture.root, externalIds: [MESSAGE_ID] });

    expect(statuses).toMatchObject([{ externalId: MESSAGE_ID, status: 'uncited' }]);
  });

  it('reports partial and then done as assertions cite the source record', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });
    const citation = await storeSource(fixture, MESSAGE_ID, 2);
    await storeSource(fixture, OTHER_ID, 1);
    const first = await storeAssertion(fixture, 'First', citation);

    const partial = await readIngestionStatus({ storePath: fixture.root, externalIds: [MESSAGE_ID, OTHER_ID] });

    expect(partial.statuses).toMatchObject([
      { externalId: MESSAGE_ID, status: 'partial', citedBy: [first] },
      { externalId: OTHER_ID, status: 'uncited' },
    ]);

    await storeAssertion(fixture, 'Second', citation);
    const done = await readIngestionStatus({ storePath: fixture.root, externalIds: [MESSAGE_ID] });

    expect(done.statuses).toMatchObject([{ externalId: MESSAGE_ID, status: 'done' }]);
  });

  it('does not count an external source as a citation', async () => {
    const fixture = await createKbStoreFixture({ layout, records: [] });
    await storeSource(fixture, MESSAGE_ID, 1);
    await storeAssertion(fixture, 'External', { url: 'https://example.com/thread' });

    const { statuses } = await readIngestionStatus({ storePath: fixture.root, externalIds: [MESSAGE_ID] });

    expect(statuses).toMatchObject([{ externalId: MESSAGE_ID, status: 'uncited' }]);
  });
});

describe('readIngestionStatus in a legacy store', () => {
  it('reports an assertion file that the reader cannot map', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [] });
    const brokenPath = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const { problems } = await readIngestionStatus({ storePath: fixture.root, externalIds: [] });

    expect(problems.map((problem) => problem.path)).toEqual([brokenPath]);
    expect(problems[0]?.errors.length).toBeGreaterThan(0);
  });
});

// region | Helpers

/** Writes an assertion that cites `citation`, a record reference or an external source, and returns its path. */
async function storeAssertion(
  fixture: KbStoreFixture,
  title: string,
  citation: string | KbAssertionSource,
): Promise<string> {
  const result = await createAssertion({
    root: fixture.root,
    folder: 'correspondence',
    assertion: {
      title,
      createdAt: '2026-05-01',
      updatedAt: '2026-05-01',
      tags: ['client'],
      addressedBy: [],
      sources: [typeof citation === 'string' ? { record: citation } : citation],
      extra: {},
      body: '\nBody.\n',
    },
  });
  if (!result.ok) throw new Error(`assertion "${title}" was refused: ${result.errors.join('; ')}`);
  return `${fixture.root}/${result.record.path}`;
}

/**
 * Writes the source record of `externalId`, expecting `expected` assertions, and returns the citation that an
 * assertion of the fixture's layout records: the link in a legacy store, and the record's reference in a memex store.
 */
async function storeSource(fixture: KbStoreFixture, externalId: string, expected: number): Promise<string> {
  const result = await writeSource({
    storePath: fixture.root,
    source: {
      externalId,
      date: '2026-05-01T00:00:00Z',
      author: 'Zoë <zoe@example.com>',
      recipients: ['Client <client@example.com>'],
      title: 'A message',
      extra: { [EXPECTED_ASSERTIONS_FIELD]: expected },
      document: 'Hello.\n',
    },
  });
  if (result.status !== 'written') throw new Error(`source "${externalId}" was not written: ${result.status}`);
  return fixture.layout === 'legacy' ? result.link : basename(result.path, '.md');
}

// endregion | Helpers

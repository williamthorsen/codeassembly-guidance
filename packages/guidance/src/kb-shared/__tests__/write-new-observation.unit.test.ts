import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { NewObservation } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture } from '../../test-utils/create-kb-store-fixture.ts';
import { writeNewObservation } from '../write-new-observation.ts';

const OBSERVATION: NewObservation = {
  id: '01HZZZZZZZZZZZZZZZZZZZZZZZ',
  createdAt: '2026-06-04T06:57:22Z',
  cwd: '/tmp/work',
  title: 'Noticed a thing',
  tags: [],
  addressedBy: [],
  extra: {},
  body: 'Body text.\n',
};

describe(writeNewObservation, () => {
  it.each(['legacy', 'memex'] as const)('returns the absolute path of a %s record', async (layout) => {
    const { root } = await createKbStoreFixture({ layout, records: [] });

    const outcome = await writeNewObservation({ storePath: root, observation: OBSERVATION });

    expect(outcome).toMatchObject({ ok: true, capturedAt: '2026-06-04T06:57:22Z' });
    if (!outcome.ok) return;
    expect(outcome.path.startsWith(`${root}/`)).toBe(true);
    expect(await readFile(outcome.path, 'utf8')).toContain('Body text.');
  });

  it('writes a body that begins with a blank line as the note renderer does, with one separator line', async () => {
    const { root } = await createKbStoreFixture({ layout: 'legacy', records: [] });

    const outcome = await writeNewObservation({ storePath: root, observation: { ...OBSERVATION, body: '\nBody.\n' } });

    if (!outcome.ok) throw new Error(outcome.errors.join('; '));
    expect(await readFile(outcome.path, 'utf8')).toMatch(/\n---\n\nBody\.\n$/);
  });

  it('returns the errors of a record that kb refuses as invalid', async () => {
    const { root } = await createKbStoreFixture({ layout: 'legacy', records: [] });

    const outcome = await writeNewObservation({ storePath: root, observation: { ...OBSERVATION, cwd: '' } });

    expect(outcome).toEqual({ ok: false, errors: ['missing required field: cwd'] });
  });

  it('throws when the store already contains the id', async () => {
    const { root } = await createKbStoreFixture({ layout: 'legacy', records: [] });
    await writeNewObservation({ storePath: root, observation: OBSERVATION });

    await expect(writeNewObservation({ storePath: root, observation: OBSERVATION })).rejects.toThrow(
      /refused the observation as exists/,
    );
    expect(await readFile(join(root, 'content', 'events', `${OBSERVATION.id}.md`), 'utf8')).toContain('Body text.');
  });
});

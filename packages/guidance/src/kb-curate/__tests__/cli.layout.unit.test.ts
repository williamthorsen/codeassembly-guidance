import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture, type KbFixtureRecord } from '../../test-utils/create-kb-store-fixture.ts';
import { runCurate } from '../cli.ts';

const NOW = new Date('2026-05-24T14:35:00Z');
const CREATED = '2026-05-01T08:17:23Z';

const RECORDS: readonly KbFixtureRecord[] = [
  {
    key: 'target',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Target',
      createdAt: CREATED,
      updatedAt: CREATED,
      tags: ['ops'],
      addressedBy: [],
      extra: {},
      body: 'Target body.\n',
    },
  },
  {
    key: 'linker',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Linker',
      createdAt: CREATED,
      updatedAt: CREATED,
      tags: ['ts'],
      addressedBy: [],
      extra: {},
      body: 'Linker body.\n',
    },
  },
];

describe('runCurate --apply against a memex store', () => {
  it('canonicalizes alias tags through kb and leaves no tag-alias finding', async () => {
    const { root } = await createCurateStore('memex');

    const result = await runCurate({ argv: ['--apply'], startDir: root, now: NOW, home: root });

    if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
    expect(result.applied).toStrictEqual([
      expect.objectContaining({ rule: 'tag-alias', ok: true, operation: 'updateAssertion' }),
    ]);
    expect(result.findings.filter((finding) => finding.rule === 'tag-alias')).toStrictEqual([]);
    const reader = await openKbStore({ root });
    const linker = (await reader.listAssertions()).records.find((record) => record.title === 'Linker');
    expect(linker?.tags).toStrictEqual(['typescript']);
  });

  it('does not rewrite a path-qualified wikilink', async () => {
    const { root, linkerPath } = await createCurateStore('memex');
    // memex's writer refuses a link that does not name a stem, so the link is written to the file directly.
    await writeFile(linkerPath, `${await readFile(linkerPath, 'utf8')}See [[stale/Target]].\n`);

    const result = await runCurate({ argv: ['--apply'], startDir: root, now: NOW, home: root });

    if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
    expect(result.applied?.filter((fix) => fix.operation === 'rewrite-wikilink')).toStrictEqual([]);
    expect(await readFile(linkerPath, 'utf8')).toContain('[[stale/Target]]');
  });
});

describe('runCurate --apply against a legacy store', () => {
  it('retags through kb-edit and rewrites a stale path-qualified wikilink', async () => {
    const { root, linkerPath, targetPath } = await createCurateStore('legacy');
    await writeFile(linkerPath, `${await readFile(linkerPath, 'utf8')}See [[stale/Target]].\n`);

    const result = await runCurate({ argv: ['--apply'], startDir: root, now: NOW, home: root });

    if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
    // From source, the sibling kb-edit bundle is absent, so the retag reports a failure; the operation shows the route.
    expect(result.applied).toContainEqual(expect.objectContaining({ rule: 'tag-alias', operation: 'kb-edit --retag' }));
    expect(result.applied).toContainEqual(expect.objectContaining({ operation: 'rewrite-wikilink', ok: true }));
    const canonical = relative(root, targetPath).replace(/\.md$/, '');
    expect(await readFile(linkerPath, 'utf8')).toContain(`[[${canonical}]]`);
  });
});

// region | Helpers

/** Creates a store of `layout` whose linker assertion has an alias tag, with an alias map that names it. */
async function createCurateStore(
  layout: StoreLayout,
): Promise<{ root: string; linkerPath: string; targetPath: string }> {
  const fixture = await createKbStoreFixture({ layout, records: RECORDS });
  await writeFile(join(fixture.root, '.kb', 'tag-aliases.yaml'), 'aliases:\n  typescript: [ts]\n', 'utf8');
  const linkerPath = fixture.paths.get('linker');
  const targetPath = fixture.paths.get('target');
  if (linkerPath === undefined || targetPath === undefined) throw new Error('fixture did not write its assertions');
  return { root: fixture.root, linkerPath, targetPath };
}

// endregion | Helpers

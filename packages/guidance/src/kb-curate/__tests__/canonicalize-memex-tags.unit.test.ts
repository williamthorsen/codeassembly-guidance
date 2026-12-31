import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Finding } from '@williamthorsen/kb';
import { writeSource } from '@williamthorsen/kb/sources';
import { openKbStore } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture } from '../../test-utils/create-kb-store-fixture.ts';
import { canonicalizeMemexTags } from '../apply/canonicalize-memex-tags.ts';

const CREATED = '2026-05-01T08:17:23Z';
const OBSERVATION_ID = '01HZCEVENTAAAAAAAAAAAAAAAA';

describe(canonicalizeMemexTags, () => {
  it('writes canonical, deduplicated tags to an assertion and an observation and changes nothing else', async () => {
    const { root, assertionPath, observationPath } = await createAliasedStore();
    const before = await readRecords(root);

    const fixes = await canonicalizeMemexTags({
      kbPath: root,
      findings: [buildTagAliasFinding(observationPath), buildTagAliasFinding(assertionPath)],
    });

    expect(fixes.map((fix) => fix.path)).toStrictEqual([assertionPath, observationPath].toSorted());
    expect(fixes).toContainEqual({ path: assertionPath, rule: 'tag-alias', ok: true, operation: 'updateAssertion' });
    expect(fixes).toContainEqual({
      path: observationPath,
      rule: 'tag-alias',
      ok: true,
      operation: 'updateObservation',
    });
    const after = await readRecords(root);
    expect(after.assertion).toStrictEqual({ ...before.assertion, tags: ['typescript', 'node'] });
    expect(after.observation).toStrictEqual({ ...before.observation, tags: ['typescript'] });
  });

  it('skips a record whose tags are already canonical', async () => {
    const { root, assertionPath } = await createAliasedStore();
    await canonicalizeMemexTags({ kbPath: root, findings: [buildTagAliasFinding(assertionPath)] });
    const content = await readFile(assertionPath, 'utf8');

    const fixes = await canonicalizeMemexTags({ kbPath: root, findings: [buildTagAliasFinding(assertionPath)] });

    expect(fixes).toStrictEqual([]);
    expect(await readFile(assertionPath, 'utf8')).toBe(content);
  });

  it('reports a source, an unmappable record, and an unknown file as not applicable without writing them', async () => {
    const { root, assertionPath } = await createAliasedStore();
    const source = await writeSource({
      storePath: root,
      source: { externalId: 'email:1', date: '2026-05-01', author: 'a', recipients: [], document: 'Hello.\n' },
    });
    // Corrupt a mapped field, because memex does not list a file without frontmatter as a record at all.
    const unmappablePath = assertionPath;
    const assertion = await readFile(assertionPath, 'utf8');
    await writeFile(assertionPath, assertion.replace(/^updated-at: .*$/m, 'updated-at: never'));
    const strayPath = join(root, 'notes.md');
    await writeFile(strayPath, '---\ntags: [ts]\n---\n\nStray.\n');
    const contents = await Promise.all([source.path, unmappablePath, strayPath].map((path) => readFile(path, 'utf8')));

    const fixes = await canonicalizeMemexTags({
      kbPath: root,
      findings: [source.path, unmappablePath, strayPath].map((path) => buildTagAliasFinding(path)),
    });

    const messages = new Map(fixes.map((fix) => [fix.path, fix]));
    expect(messages.get(source.path)).toMatchObject({
      ok: false,
      operation: 'none',
      message: expect.stringContaining("source's tags"),
    });
    expect(messages.get(unmappablePath)).toMatchObject({
      ok: false,
      operation: 'none',
      message: expect.stringContaining('cannot map'),
    });
    expect(messages.get(strayPath)).toMatchObject({
      ok: false,
      operation: 'none',
      message: expect.stringContaining('does not read'),
    });
    expect(
      await Promise.all([source.path, unmappablePath, strayPath].map((path) => readFile(path, 'utf8'))),
    ).toStrictEqual(contents);
  });

  it('ignores findings of other rules', async () => {
    const { root, assertionPath } = await createAliasedStore();

    const fixes = await canonicalizeMemexTags({
      kbPath: root,
      findings: [{ ...buildTagAliasFinding(assertionPath), rule: 'paths.user-home' }],
    });

    expect(fixes).toStrictEqual([]);
  });
});

// region | Helpers

/** Builds a `tag-alias` finding against `path`. */
function buildTagAliasFinding(path: string): Finding {
  return { path, rule: 'tag-alias', severity: 'warning', message: 'alias tag' };
}

/** Creates a memex store whose assertion and observation each carry alias tags, with an alias map that names them. */
async function createAliasedStore() {
  const fixture = await createKbStoreFixture({
    layout: 'memex',
    records: [
      {
        key: 'assertion',
        kind: 'assertion',
        folder: null,
        assertion: {
          title: 'Sample',
          createdAt: CREATED,
          updatedAt: CREATED,
          tags: ['ts', 'node', 'typescript'],
          addressedBy: [],
          extra: {},
          body: 'Body.\n',
        },
      },
      {
        key: 'observation',
        kind: 'observation',
        observation: {
          id: OBSERVATION_ID,
          createdAt: CREATED,
          title: 'Noticed',
          cwd: '/work',
          tags: ['ts'],
          addressedBy: [],
          extra: {},
          body: 'Body.\n',
        },
      },
    ],
  });
  await writeFile(join(fixture.root, '.kb', 'tag-aliases.yaml'), 'aliases:\n  typescript: [ts]\n', 'utf8');
  return {
    root: fixture.root,
    assertionPath: requirePath(fixture.paths, 'assertion'),
    observationPath: requirePath(fixture.paths, 'observation'),
  };
}

/** Reads the store's one assertion and one observation through `kb`'s reader. */
async function readRecords(root: string) {
  const reader = await openKbStore({ root });
  const [assertion] = (await reader.listAssertions()).records;
  const [observation] = (await reader.listObservations()).records;
  return { assertion, observation };
}

/** Returns the fixture path for `key`, throwing when the fixture did not write it. */
function requirePath(paths: ReadonlyMap<string, string>, key: string): string {
  const path = paths.get(key);
  if (path === undefined) throw new Error(`fixture did not write ${key}`);
  return path;
}

// endregion | Helpers

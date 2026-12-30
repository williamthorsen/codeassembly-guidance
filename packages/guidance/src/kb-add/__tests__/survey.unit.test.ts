import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture, type KbFixtureRecord } from '../../test-utils/create-kb-store-fixture.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { surveyKb } from '../survey.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const NOTE =
  '---\ntitle: A\nrecordType: assertion\ncreated: 2026-05-01\nupdated: 2026-05-01\ntags: [x]\n---\n\nBody.\n';

describe(surveyKb, () => {
  it('reports each declared domain with its description, review state, and note count', async () => {
    const kbPath = await makeStore({
      '.kb/taxonomy.yaml': 'domains:\n  engineering: Software engineering practice\nprovisional:\n  languages:\n',
      'content/assertions/engineering/Tooling.md': NOTE,
      'content/assertions/engineering/Testing.md': NOTE,
    });

    const survey = await surveyKb({ kbPath });

    expect(survey.domains).toEqual([
      { path: 'engineering', description: 'Software engineering practice', provisional: false, noteCount: 2 },
      { path: 'languages', description: '', provisional: true, noteCount: 0 },
    ]);
  });

  it('counts a domain as containing every note beneath it, so a grouping domain is reported as populated', async () => {
    const kbPath = await makeStore({
      '.kb/taxonomy.yaml': 'domains:\n  engineering: Practice\n  engineering/tooling: Build and test tooling\n',
      'content/assertions/engineering/tooling/Vite.md': NOTE,
      'content/assertions/engineering/tooling/deep/Nested.md': NOTE,
    });

    const survey = await surveyKb({ kbPath });

    expect(survey.domains.map((domain) => [domain.path, domain.noteCount])).toEqual([
      ['engineering', 2],
      ['engineering/tooling', 2],
    ]);
  });

  it('reports a folder containing notes that the taxonomy does not declare as a domain', async () => {
    const kbPath = await makeStore({
      '.kb/taxonomy.yaml': 'domains:\n  engineering: Practice\n',
      'content/assertions/engineering/Tooling.md': NOTE,
      'content/assertions/languages/typescript/Types.md': NOTE,
    });

    const survey = await surveyKb({ kbPath });

    expect(survey.undeclaredFolders).toEqual([{ path: 'languages/typescript', noteCount: 1 }]);
  });

  it('reports a folder nested under a declared domain as undeclared', async () => {
    const kbPath = await makeStore({
      '.kb/taxonomy.yaml': 'domains:\n  engineering: Practice\n',
      'content/assertions/engineering/tooling/Vite.md': NOTE,
    });

    const survey = await surveyKb({ kbPath });

    expect(survey.undeclaredFolders).toEqual([{ path: 'engineering/tooling', noteCount: 1 }]);
  });

  it('reports every folder containing notes and an empty domain list when the store does not declare a taxonomy', async () => {
    const kbPath = await makeStore({
      'content/assertions/engineering/Tooling.md': NOTE,
      'content/assertions/languages/Types.md': NOTE,
    });

    const survey = await surveyKb({ kbPath });

    expect(survey.domains).toEqual([]);
    expect(survey.undeclaredFolders).toEqual([
      { path: 'engineering', noteCount: 1 },
      { path: 'languages', noteCount: 1 },
    ]);
  });

  it('does not count any folder for a note at the assertions root', async () => {
    const kbPath = await makeStore({ 'content/assertions/Loose.md': NOTE });

    const survey = await surveyKb({ kbPath });

    expect(survey.undeclaredFolders).toEqual([]);
  });

  it('counts an assertion file that the reader cannot map toward its folder', async () => {
    const kbPath = await makeStore({
      'content/assertions/engineering/Tooling.md': NOTE,
      'content/assertions/engineering/Broken.md': '# Not a record\n',
    });

    const survey = await surveyKb({ kbPath });

    expect(survey.undeclaredFolders).toEqual([{ path: 'engineering', noteCount: 2 }]);
  });

  it("reports the store's declared scope, kind, and repo", async () => {
    const kbPath = await makeStore({
      '.kb/config.yaml': 'scope: Decisions about the app.\nkind: project\nrepo: acme/app\n',
    });

    const survey = await surveyKb({ kbPath });

    expect(survey).toMatchObject({
      scope: 'Decisions about the app.',
      kind: 'project',
      repo: 'acme/app',
      declared: true,
    });
  });

  it('reports scope and visibility from store.yaml and kind and repo from .kb/config.yaml in a memex store', async () => {
    const kbPath = await makeStore({
      '.kb/config.yaml': 'kind: project\nrepo: acme/app\n',
      'store.yaml': 'spec-version: 1\nid: app\nscope: Decisions about the app.\nvisibility: shared\n',
    });

    const survey = await surveyKb({ kbPath });

    expect(survey).toMatchObject({
      scope: 'Decisions about the app.',
      kind: 'project',
      repo: 'acme/app',
      declared: true,
      visibility: 'shared',
    });
  });

  it('reports a store without a declaration as undeclared', async () => {
    const kbPath = await makeStore({});

    const survey = await surveyKb({ kbPath });

    expect(survey).toMatchObject({ scope: null, kind: null, declared: false });
    expect(survey).not.toHaveProperty('repo');
  });

  it('names the taxonomy path even when the file does not exist', async () => {
    const kbPath = await makeStore({ 'content/assertions/engineering/Tooling.md': NOTE });

    const survey = await surveyKb({ kbPath });

    expect(survey.taxonomyPath).toBe(join(kbPath, '.kb', 'taxonomy.yaml'));
  });
});

describe.each(LAYOUTS)('surveyKb in a %s store', (layout) => {
  it('counts the assertions of each folder under the assertions root', async () => {
    const fixture = await createKbStoreFixture({
      layout,
      records: [
        assertionIn('a', 'engineering'),
        assertionIn('b', 'engineering'),
        assertionIn('c', 'languages/typescript'),
      ],
    });
    await writeFile(join(fixture.root, '.kb', 'taxonomy.yaml'), 'domains:\n  engineering: Practice\n');

    const survey = await surveyKb({ kbPath: fixture.root });

    expect(survey.domains).toEqual([
      { path: 'engineering', description: 'Practice', provisional: false, noteCount: 2 },
    ]);
    expect(survey.undeclaredFolders).toEqual([{ path: 'languages/typescript', noteCount: 1 }]);
  });
});

// region | Helpers

/** Builds an assertion record keyed and titled by `key` in `folder`. */
function assertionIn(key: string, folder: string): KbFixtureRecord {
  return {
    key,
    kind: 'assertion',
    folder,
    assertion: {
      title: key,
      createdAt: '2026-05-01',
      updatedAt: '2026-05-01',
      tags: ['x'],
      addressedBy: [],
      extra: {},
      body: '\nBody.\n',
    },
  };
}

/** Creates a temp store with an initialized `.kb/` and the given store-root-relative files; returns its path. */
async function makeStore(files: Record<string, string>): Promise<string> {
  const kbPath = makeScratchDir('kb-add-survey-');
  await mkdir(join(kbPath, '.kb'), { recursive: true });
  for (const [relativePath, content] of Object.entries(files)) {
    const full = join(kbPath, relativePath);
    await mkdir(join(full, '..'), { recursive: true });
    await writeFile(full, content, 'utf8');
  }
  return kbPath;
}

// endregion | Helpers

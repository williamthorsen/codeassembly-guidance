import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readDeclaredSpecs, rewritePinnedVersions, syncPinnedVersions } from '../sync-pinned-versions.ts';

const DECLARED = new Map([
  ['@scope/tool', '2.0.0'],
  ['agent-logic', '0.30.0'],
]);

describe(rewritePinnedVersions, () => {
  it('rewrites every pin of a declared package to its declared version', () => {
    const text = 'run `pnpm dlx agent-logic@0.29.0 rules`, then agent-logic@0.29.0 convert';

    expect(rewritePinnedVersions(text, DECLARED)).toStrictEqual({
      text: 'run `pnpm dlx agent-logic@0.30.0 rules`, then agent-logic@0.30.0 convert',
      errors: [],
    });
  });

  it('matches a scoped name whole', () => {
    expect(rewritePinnedVersions('npx @scope/tool@1.0.0', DECLARED).text).toBe('npx @scope/tool@2.0.0');
  });

  it('leaves undeclared packages and longer names that contain a declared one untouched', () => {
    const text = '@playwright/mcp@0.0.84 my-agent-logic@0.1.0 @other/agent-logic@0.1.0 foo@1.0.0';

    expect(rewritePinnedVersions(text, DECLARED).text).toBe(text);
  });

  it('keeps trailing sentence punctuation outside the version', () => {
    expect(rewritePinnedVersions('Use agent-logic@0.29.0. Or agent-logic@0.29.0, or not;', DECLARED).text).toBe(
      'Use agent-logic@0.30.0. Or agent-logic@0.30.0, or not;',
    );
  });

  it('rewrites a prerelease pin', () => {
    expect(rewritePinnedVersions('agent-logic@1.0.0-rc.1', DECLARED).text).toBe('agent-logic@0.30.0');
  });

  it('refuses a declared package whose spec is not an exact version, once per package', () => {
    const declared = new Map([['vitest', 'catalog:']]);
    const text = 'vitest@4.0.0 and vitest@4.0.0';

    expect(rewritePinnedVersions(text, declared)).toStrictEqual({
      text,
      errors: [{ packageName: 'vitest', spec: 'catalog:' }],
    });
  });
});

describe(readDeclaredSpecs, () => {
  it('collects the specs of every dependency field', () => {
    const manifest = {
      dependencies: { a: '1.0.0' },
      devDependencies: { b: 'catalog:' },
      peerDependencies: { c: '^2.0.0' },
      scripts: { build: 'x' },
    };

    expect(readDeclaredSpecs(manifest)).toStrictEqual(
      new Map([
        ['a', '1.0.0'],
        ['b', 'catalog:'],
        ['c', '^2.0.0'],
      ]),
    );
  });

  it('returns an empty map for a value that is not an object', () => {
    expect(readDeclaredSpecs(null).size).toBe(0);
  });
});

describe(syncPinnedVersions, () => {
  let contentDir: string;

  beforeEach(async () => {
    contentDir = makeScratchDir('sync-pinned-versions-');
    await mkdir(path.join(contentDir, 'skills', 'x'), { recursive: true });
  });

  it('reports only the Markdown files whose pins differ', async () => {
    const stalePath = path.join(contentDir, 'skills', 'x', 'SKILL.md');
    await writeFile(stalePath, 'agent-logic@0.29.0\n', 'utf8');
    await writeFile(path.join(contentDir, 'current.md'), 'agent-logic@0.30.0\n', 'utf8');
    await writeFile(path.join(contentDir, 'bundle.mjs'), 'agent-logic@0.29.0\n', 'utf8');

    expect(await syncPinnedVersions(contentDir, DECLARED)).toStrictEqual([
      { filePath: stalePath, text: 'agent-logic@0.30.0\n', isStale: true, errors: [] },
    ]);
  });
});

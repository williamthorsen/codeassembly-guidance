import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { listInventoryScopes } from '../inventory.ts';

describe(listInventoryScopes, () => {
  it('lists the workspace packages as repository-relative paths', () => {
    const repo = makeScratchDir('inventory-');
    writeFileSync(path.join(repo, 'package.json'), '{"name": "root", "private": true}');
    writeFileSync(path.join(repo, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n");
    for (const name of ['b', 'a']) {
      mkdirSync(path.join(repo, 'packages', name), { recursive: true });
      writeFileSync(path.join(repo, 'packages', name, 'package.json'), `{"name": "${name}"}`);
    }

    expect(listInventoryScopes(repo, 'workspace-packages')).toEqual(['packages/a', 'packages/b']);
    expect(listInventoryScopes(repo, 'repository')).toEqual(['.']);
    expect(listInventoryScopes(repo, 'recorded')).toEqual([]);
  });

  it('yields the whole repository for a clone without a workspace', () => {
    const repo = makeScratchDir('inventory-');
    writeFileSync(path.join(repo, 'package.json'), '{"name": "single"}');

    expect(listInventoryScopes(repo, 'workspace-packages')).toEqual(['.']);
  });
});

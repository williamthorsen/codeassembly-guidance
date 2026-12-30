import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../make-scratch-dir.ts';
import { snapshotStoreFiles } from '../snapshot-store-files.ts';

describe(snapshotStoreFiles, () => {
  it('reads every nested file by its relative path, in path order', async () => {
    const root = makeScratchDir('snapshot-');
    await mkdir(join(root, 'b', 'c'), { recursive: true });
    await writeFile(join(root, 'b', 'c', 'deep.md'), 'deep', 'utf8');
    await writeFile(join(root, 'a.md'), 'top', 'utf8');

    const snapshot = await snapshotStoreFiles(root);

    expect([...snapshot]).toEqual([
      ['a.md', 'top'],
      ['b/c/deep.md', 'deep'],
    ]);
  });
});

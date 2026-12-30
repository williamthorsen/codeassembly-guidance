import { symlink } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { writeMemexManifest } from '../../test-utils/write-memex-manifest.ts';
import { listUnsearchedPrivateStores } from '../list-unsearched-private-stores.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const STORES = join(FIXTURES, 'visibility-registry', 'stores');

const REGISTERED = [
  { name: 'invalid-config-vault', path: join(FIXTURES, 'invalid-config-vault') },
  { name: 'missing-vault', path: join(STORES, 'missing-vault') },
  { name: 'no-config-vault', path: join(STORES, 'no-config-vault') },
  { name: 'private-vault', path: join(STORES, 'private-vault') },
  { name: 'shared-vault', path: join(STORES, 'shared-vault') },
  { name: 'undeclared-vault', path: join(STORES, 'undeclared-vault') },
];

describe(listUnsearchedPrivateStores, () => {
  it('lists every unsearched store that is private or whose config cannot be read, and omits the shared store', async () => {
    const result = await listUnsearchedPrivateStores({ registeredStores: REGISTERED, searchedPaths: [] });

    expect(result.map((store) => store.name)).toEqual([
      'invalid-config-vault',
      'missing-vault',
      'no-config-vault',
      'private-vault',
      'undeclared-vault',
    ]);
  });

  it("reads a memex store's visibility from store.yaml", async () => {
    const sharedStore = makeScratchDir('unsearched-shared-');
    await writeMemexManifest(sharedStore, { scope: 'Shared records.', visibility: 'shared' });
    const privateStore = makeScratchDir('unsearched-private-');
    await writeMemexManifest(privateStore, { scope: 'Private records.', visibility: 'private' });

    const result = await listUnsearchedPrivateStores({
      registeredStores: [
        { name: 'memex-private', path: privateStore },
        { name: 'memex-shared', path: sharedStore },
      ],
      searchedPaths: [],
    });

    expect(result.map((store) => store.name)).toEqual(['memex-private']);
  });

  it('omits a searched store', async () => {
    const result = await listUnsearchedPrivateStores({
      registeredStores: REGISTERED,
      searchedPaths: [join(STORES, 'private-vault'), join(STORES, 'undeclared-vault')],
    });

    expect(result.map((store) => store.name)).toEqual(['invalid-config-vault', 'missing-vault', 'no-config-vault']);
  });

  it('treats a store searched through a symlink as searched', async () => {
    const linkPath = join(makeScratchDir('unsearched-'), 'private-link');
    await symlink(join(STORES, 'private-vault'), linkPath);

    const result = await listUnsearchedPrivateStores({
      registeredStores: [{ name: 'private-vault', path: join(STORES, 'private-vault') }],
      searchedPaths: [linkPath],
    });

    expect(result).toEqual([]);
  });
});

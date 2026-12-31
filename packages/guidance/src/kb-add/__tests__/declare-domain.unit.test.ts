import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { declareDomain } from '../declare-domain.ts';

const NOTE =
  '---\ntitle: A\nrecordType: assertion\ncreated: 2026-05-01\nupdated: 2026-05-01\ntags: [x]\n---\n\nBody.\n';

describe(declareDomain, () => {
  it('declares the note folder and every undeclared ancestor, leaving ancestors bare and provisional', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n  engineering: Practice\n' });
    const notePath = await writeNoteAt(kbPath, 'languages/typescript/Types.md');

    const placement = await declareDomain({
      kbPath,
      notePath,
      layout: 'legacy',
      description: 'The TypeScript language',
      auto: false,
    });

    expect(placement).toEqual({
      domain: 'languages/typescript',
      added: [
        { path: 'languages', provisional: true },
        { path: 'languages/typescript', provisional: false },
      ],
    });
    expect(await readTaxonomy(kbPath)).toBe(
      'domains:\n  engineering: Practice\n  languages/typescript: The TypeScript language\nprovisional:\n  languages:\n',
    );
  });

  it('leaves the taxonomy byte-identical when a domain already declares the note folder', async () => {
    const original = '# Curated by hand\ndomains:\n  languages: Programming languages\n';
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': original });
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');

    const placement = await declareDomain({ kbPath, notePath, layout: 'legacy', description: 'Ignored', auto: false });

    expect(placement).toEqual({ domain: 'languages', added: [] });
    expect(await readTaxonomy(kbPath)).toBe(original);
  });

  it('declares a domain bare when a description was not supplied', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n' });
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');

    await declareDomain({ kbPath, notePath, layout: 'legacy', description: null, auto: false });

    expect(await readTaxonomy(kbPath)).toContain('provisional:\n  languages:\n');
  });

  it('declares a described domain as provisional under --auto', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n' });
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');

    const placement = await declareDomain({
      kbPath,
      notePath,
      layout: 'legacy',
      description: 'Programming languages',
      auto: true,
    });

    expect(placement?.added).toEqual([{ path: 'languages', provisional: true }]);
    expect(await readTaxonomy(kbPath)).toContain('provisional:\n  languages: Programming languages\n');
  });

  it('leaves a store without a taxonomy file untouched and does not report a placement', async () => {
    const kbPath = await makeStore({});
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');

    const placement = await declareDomain({
      kbPath,
      notePath,
      layout: 'legacy',
      description: 'Languages',
      auto: false,
    });

    expect(placement).toBeUndefined();
    await expect(readTaxonomy(kbPath)).rejects.toThrow();
  });

  it('declares the first domain of a store whose taxonomy file declares nothing', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': '' });
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');

    const placement = await declareDomain({
      kbPath,
      notePath,
      layout: 'legacy',
      description: 'Programming languages',
      auto: false,
    });

    expect(placement).toEqual({ domain: 'languages', added: [{ path: 'languages', provisional: false }] });
    expect(await readTaxonomy(kbPath)).toBe('domains:\n  languages: Programming languages\n');
  });

  it('reports a note at the assertions root as not being under any domain', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n  languages: Programming languages\n' });
    const notePath = await writeNoteAt(kbPath, 'Loose.md');

    const placement = await declareDomain({ kbPath, notePath, layout: 'legacy', description: null, auto: false });

    expect(placement).toEqual({ domain: null, added: [] });
    expect(await readTaxonomy(kbPath)).toBe('domains:\n  languages: Programming languages\n');
  });

  it('returns a warning naming the undeclared domain when the taxonomy cannot be appended to', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains: not-a-mapping\n' });
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');

    const placement = await declareDomain({
      kbPath,
      notePath,
      layout: 'legacy',
      description: 'Languages',
      auto: false,
    });

    expect(placement?.domain).toBe('languages');
    expect(placement?.added).toEqual([]);
    expect(placement?.warning).toContain('could not declare domain "languages"');
  });

  it('reports a warning rather than throwing when the taxonomy cannot be read', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n' });
    const notePath = await writeNoteAt(kbPath, 'languages/Types.md');
    await chmod(join(kbPath, '.kb', 'taxonomy.yaml'), 0o000);

    const placement = await declareDomain({ kbPath, notePath, layout: 'legacy', description: null, auto: false });

    await chmod(join(kbPath, '.kb', 'taxonomy.yaml'), 0o644);
    expect(placement?.warning).toContain('could not declare domain "languages"');
  });

  it('resolves the domain of a memex note against records/assertions', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n' });
    const notePath = await writeNoteAt(kbPath, 'ops/deploy/sample--01JH5Z3V8Q9W2X4Y6Z8A0B2C4D.md', 'memex');

    const placement = await declareDomain({ kbPath, notePath, layout: 'memex', description: 'Deploys', auto: false });

    expect(placement).toEqual({
      domain: 'ops/deploy',
      added: [
        { path: 'ops', provisional: true },
        { path: 'ops/deploy', provisional: false },
      ],
    });
  });

  it('reports a memex note at records/assertions as not being under any domain', async () => {
    const kbPath = await makeStore({ '.kb/taxonomy.yaml': 'domains:\n' });
    const notePath = await writeNoteAt(kbPath, 'sample--01JH5Z3V8Q9W2X4Y6Z8A0B2C4D.md', 'memex');

    const placement = await declareDomain({ kbPath, notePath, layout: 'memex', description: null, auto: false });

    expect(placement).toEqual({ domain: null, added: [] });
  });
});

// region | Helpers

/** Creates a temp store with an initialized `.kb/` and the given store-root-relative files; returns its path. */
async function makeStore(files: Record<string, string>): Promise<string> {
  const kbPath = makeScratchDir('kb-add-declare-');
  await mkdir(join(kbPath, '.kb'), { recursive: true });
  for (const [relativePath, content] of Object.entries(files)) {
    await writeFile(join(kbPath, relativePath), content, 'utf8');
  }
  return kbPath;
}

/** Reads the store's `.kb/taxonomy.yaml`; rejects when the file is absent. */
async function readTaxonomy(kbPath: string): Promise<string> {
  return readFile(join(kbPath, '.kb', 'taxonomy.yaml'), 'utf8');
}

/** Writes a note at a path relative to the assertions root of `layout` and returns its absolute path. */
async function writeNoteAt(kbPath: string, relativePath: string, layout: StoreLayout = 'legacy'): Promise<string> {
  const root = [layout === 'memex' ? 'records' : 'content', 'assertions'];
  const notePath = join(kbPath, ...root, relativePath);
  await mkdir(join(notePath, '..'), { recursive: true });
  await writeFile(notePath, NOTE, 'utf8');
  return notePath;
}

// endregion | Helpers

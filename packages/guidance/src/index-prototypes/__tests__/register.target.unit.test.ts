import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runIndexPrototypes } from '../cli.ts';

const NOW = new Date('2026-12-06T22:00:00.000Z');

describe('register: target and URL', () => {
  it('registers a prototype without a URL', async () => {
    const setDir = makeSetDir();

    const result = await runIndexPrototypes({
      argv: ['register', '--set-dir', setDir, '--set-title', 'S', '--slug', 'a', '--title', 'A', '--target', 'local'],
      now: NOW,
    });

    expect(result).toMatchObject({ ok: true, entry: { slug: 'a', url: null } });
    expect(await readManifestFile(setDir)).toMatchObject({ target: 'local', entries: [{ url: null }] });
  });

  it("records claude-artifact as the target of a set whose first registration doesn't name one", async () => {
    const setDir = makeSetDir();

    await register(setDir, 'a', NOW, ['--set-title', 'S']);

    expect(await readManifestFile(setDir)).toMatchObject({ target: 'claude-artifact' });
  });

  it('keeps the recorded target across a later registration with or without --target', async () => {
    const setDir = makeSetDir();
    await register(setDir, 'a', NOW, ['--set-title', 'S', '--target', 'local']);

    await register(setDir, 'b', NOW, []);
    const result = await register(setDir, 'c', NOW, ['--target', 'local']);

    expect(result).toMatchObject({ ok: true });
    expect(await readManifestFile(setDir)).toMatchObject({ target: 'local' });
  });

  it.each<[string, string[], string]>([
    ['a target that differs from the recorded one', ['--target', 'local'], 'target-conflict'],
    ['a target that is not slug-shaped', ['--target', 'Local Host'], 'invalid-target'],
  ])('refuses %s without writing', async (_case, flags, error) => {
    const setDir = makeSetDir();
    await register(setDir, 'a', NOW, ['--set-title', 'S']);

    const result = await register(setDir, 'b', NOW, flags);

    expect(result).toMatchObject({ ok: false, error });
    expect(await readManifestFile(setDir)).toMatchObject({ target: 'claude-artifact', entries: [{ slug: 'a' }] });
  });
});

// region | Helpers

/** Creates an empty set directory. */
function makeSetDir(): string {
  return makeScratchDir('index-prototypes-target-');
}

/** Reads the set's manifest file as parsed JSON. */
async function readManifestFile(setDir: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(setDir, 'manifest.json'), 'utf8'));
}

/** Registers `slug` with a fixed title and URL, adding `extra` flags. */
async function register(setDir: string, slug: string, now: Date, extra: string[]) {
  return runIndexPrototypes({
    argv: [
      'register',
      '--set-dir',
      setDir,
      '--slug',
      slug,
      '--title',
      `Prototype ${slug}`,
      '--url',
      'https://claude.ai/artifact/x',
      ...extra,
    ],
    now,
  });
}

// endregion | Helpers

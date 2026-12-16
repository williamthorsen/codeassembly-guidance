import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runPrepare } from '../cli.ts';
import { LOCAL_FILES } from '../clone-context.ts';
import type { SyncRun } from '../run-sync.ts';
import { type FakeCloneGitAnswers, makeFakeCloneGit } from '../test-utils/make-fake-clone-git.ts';

describe(runPrepare, () => {
  let root: string;
  let clone: string;
  let home: string;
  let kbPath: string;
  let answers: FakeCloneGitAnswers;

  beforeEach(() => {
    root = makeScratchDir('client-clone-cli-');
    clone = path.join(root, 'clone');
    home = path.join(root, 'home');
    kbPath = path.join(root, 'vaults', 'engagement');
    write(clone, 'package.json', JSON.stringify({ scripts: { deploy: 'vercel --prod', test: 'vitest' } }));
    write(home, '.agents/kb.yaml', `kbs:\n  engagement:\n    path: ${kbPath}\n`);
    write(home, '.agents/codeassembly.yaml', 'sources:\n  - name: guidance\n    path: ~/content\n');
    write(home, 'content/collections/client-engagement.md', '');
    answers = { files: ['package.json'] };
    classify({ 'package:.:deploy': 'deploy', 'package:.:test': 'none' });
  });

  it('inventories a clean clone', async () => {
    const result = await run('inventory');

    expect(result).toMatchObject({
      ok: true,
      prepared: false,
      inventory: { entryPoints: [{ id: 'package:.:deploy' }, {}] },
    });
  });

  it('refuses a clone with changes', async () => {
    answers.status = ['?? notes.md'];

    expect(await run('inventory')).toMatchObject({ ok: false, error: 'dirty-tree' });
  });

  it('writes the local files and excludes each one', async () => {
    const result = await apply();

    expect(result).toMatchObject({ ok: true, kb: { name: 'engagement', path: kbPath } });
    const settings: unknown = JSON.parse(read(LOCAL_FILES.settings));
    expect(settings).toMatchObject({ sandbox: { filesystem: { allowWrite: [kbPath] } } });
    expect(read(LOCAL_FILES.settings)).toContain('Bash(npm run deploy *)');
    expect(read(LOCAL_FILES.settings)).not.toContain('Bash(npm run test *)');
    expect(read(LOCAL_FILES.codeassemblyLocal)).toContain('- client-engagement');
    expect(read(LOCAL_FILES.codeassemblyLocal)).toContain(`path: ${path.join(home, 'content')}`);
    expect(read(LOCAL_FILES.kbBinding)).toBe(`kbs:\n  engagement:\n    path: ${kbPath}\ndefault_kb: engagement\n`);
    expect(read('.git/info/exclude').split('\n').filter(Boolean)).toStrictEqual(
      Object.values(LOCAL_FILES).map((file) => `/${file}`),
    );
  });

  it('leaves the files unchanged on a second run', async () => {
    await apply();
    const first = Object.values(LOCAL_FILES).map((file) => read(file));
    const exclude = read('.git/info/exclude');

    const second = await apply();

    expect(second).toMatchObject({ ok: true, denyRules: { added: [], removed: [] }, excludes: { added: [] } });
    expect(Object.values(LOCAL_FILES).map((file) => read(file))).toStrictEqual(first);
    expect(read('.git/info/exclude')).toBe(exclude);
  });

  it('removes the rules of an entry point that no longer exists, and keeps the developer rules', async () => {
    await apply();
    write(
      clone,
      LOCAL_FILES.settings,
      read(LOCAL_FILES.settings).replace('"deny": [', '"deny": [\n      "Bash(mine *)",'),
    );
    write(clone, 'package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    classify({ 'package:.:test': 'none' });

    const result = await apply();

    expect(result).toMatchObject({
      ok: true,
      denyRules: { removed: expect.arrayContaining(['Bash(npm run deploy *)']) },
    });
    expect(read(LOCAL_FILES.settings)).toContain('Bash(mine *)');
    expect(read(LOCAL_FILES.settings)).not.toContain('npm run deploy');
  });

  it('refuses when no source of the developer provides the conduct collection, before any write', async () => {
    write(home, '.agents/codeassembly.yaml', 'sources: []\n');

    expect(await apply()).toMatchObject({ ok: false, error: 'conduct-source-missing' });
    expect(existsSync(path.join(clone, '.agents'))).toBe(false);
  });

  it('refuses a KB that the registry does not name, before any write', async () => {
    const result = await apply('unknown');

    expect(result).toMatchObject({ ok: false, error: 'no-kb-resolvable' });
    expect(existsSync(path.join(clone, '.agents'))).toBe(false);
    expect(existsSync(path.join(clone, '.claude'))).toBe(false);
  });

  it('refuses a classification that leaves an entry point out', async () => {
    classify({ 'package:.:deploy': 'deploy' });

    expect(await apply()).toMatchObject({ ok: false, error: 'invalid-classification' });
    expect(existsSync(path.join(clone, '.agents'))).toBe(false);
  });

  it('refuses to write a file that the client tracks', async () => {
    answers.tracked = new Set([LOCAL_FILES.kbBinding]);

    expect(await apply()).toMatchObject({
      ok: false,
      error: 'tracked-target',
      details: { tracked: ['.agents/kb.yaml'] },
    });
    expect(existsSync(path.join(clone, LOCAL_FILES.settings))).toBe(false);
  });

  it('does not exclude a file that the client already ignores', async () => {
    answers.ignored = new Set([LOCAL_FILES.settings]);

    await apply();

    expect(read('.git/info/exclude')).not.toContain(LOCAL_FILES.settings);
  });

  it('excludes the paths that the sync creates', async () => {
    await apply();
    const sync = (): SyncRun => {
      answers.untracked = ['CLAUDE.local.md', '.claude/skills/'];
      return { status: 0, stderr: '', missing: false };
    };

    const result = await run('sync', [], sync);

    expect(result).toStrictEqual({ ok: true, excluded: ['/CLAUDE.local.md', '/.claude/skills/'] });
    expect(read('.git/info/exclude')).toContain('/CLAUDE.local.md\n/.claude/skills/\n');
  });

  it('stops when the sync changes a tracked file', async () => {
    await apply();
    const sync = (): SyncRun => {
      answers.changedTracked = ['CLAUDE.md'];
      return { status: 0, stderr: '', missing: false };
    };

    expect(await run('sync', [], sync)).toMatchObject({
      ok: false,
      error: 'tracked-file-changed',
      details: { changed: ['CLAUDE.md'] },
    });
  });

  it('reports a missing codeassembly command', async () => {
    await apply();

    expect(await run('sync', [], () => ({ status: null, stderr: '', missing: true }))).toMatchObject({
      error: 'codeassembly-missing',
    });
  });

  it('verifies the tree and reports an owned rule that was removed', async () => {
    await apply();
    write(clone, LOCAL_FILES.settings, read(LOCAL_FILES.settings).replace('"Bash(npm run deploy *)",', ''));

    const result = await run('verify');

    expect(result).toMatchObject({ ok: true, clean: true, missing: { denyRules: ['Bash(npm run deploy *)'] } });
  });

  async function apply(kb = 'engagement'): Promise<unknown> {
    return run('apply', ['--kb', kb, '--classification', path.join(root, 'classification.json')]);
  }

  function classify(classes: Record<string, string>): void {
    const entryPoints = Object.entries(classes).map(([id, entryClass]) => ({ id, class: entryClass }));
    writeFileSync(path.join(root, 'classification.json'), JSON.stringify({ entryPoints }));
  }

  function read(file: string): string {
    return readFileSync(path.join(clone, file), 'utf8');
  }

  async function run(subcommand: string, extra: string[] = [], runSync?: () => SyncRun): Promise<unknown> {
    return runPrepare({
      argv: [subcommand, '--clone', clone, '--kb-home', home, ...extra],
      cwd: root,
      git: makeFakeCloneGit(clone, answers),
      home,
      pathDirs: [],
      ...(runSync !== undefined && { runSync }),
    });
  }
});

// region | Helpers

function write(dir: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}

// endregion | Helpers

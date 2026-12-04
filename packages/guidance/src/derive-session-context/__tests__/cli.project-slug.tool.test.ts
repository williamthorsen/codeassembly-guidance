import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { deriveSessionContext } from '../cli.ts';

const NOW = new Date('2026-12-04T20:00:00Z');

describe('project_slug without a configured slug', () => {
  let scratch: string;

  beforeEach(() => {
    scratch = makeScratchDir('derive-session-context-project-slug-tool-');
  });

  it('names the main checkout from a linked worktree named after its ticket', async () => {
    const repo = initRepo('my-repo');
    const linked = path.join(scratch, 'my-repo.worktrees', '2');
    git(repo, 'worktree', 'add', '--quiet', linked, '-b', '2');

    const fromMain = await deriveSessionContext({ cwd: repo, branch: 'main', now: NOW, home: scratch });
    const fromLinked = await deriveSessionContext({ cwd: linked, branch: '2', now: NOW, home: scratch });

    expect(fromMain.project_slug).toBe('my-repo');
    expect(fromLinked.project_slug).toBe('my-repo');
    expect(fromLinked.ticket_dir).toBe(path.join(scratch, 'ai-artifacts', 'projects', 'my-repo', 'tickets', '2'));
  });

  it("names a submodule's checkout directory", async () => {
    const source = initRepo('source');
    const superproject = initRepo('super');
    git(
      superproject,
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      '--quiet',
      '--name',
      'renamed',
      source,
      'vendor/other-dir',
    );
    const checkout = path.join(superproject, 'vendor', 'other-dir');

    const manifest = await deriveSessionContext({ cwd: checkout, branch: 'main', now: NOW, home: scratch });

    expect(manifest.project_slug).toBe('other-dir');
  });

  it('names the working directory outside a repository', async () => {
    const dir = path.join(scratch, 'loose');
    await mkdir(dir);

    const manifest = await deriveSessionContext({ cwd: dir, branch: 'main', now: NOW, home: scratch });

    expect(manifest.project_slug).toBe('loose');
  });

  // region | Helpers

  /** Runs git in the given directory. */
  function git(dir: string, ...args: string[]): void {
    execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  }

  /** Creates a repository with one commit in a subdirectory of the scratch directory and returns its path. */
  function initRepo(name: string): string {
    const dir = path.join(scratch, name);
    git(scratch, 'init', '--quiet', '--initial-branch=main', dir);
    git(
      dir,
      '-c',
      'user.email=test@example.com',
      '-c',
      'user.name=Test',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'seed',
    );
    return dir;
  }

  // endregion | Helpers
});

import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { realGit } from '../git.ts';

describe('realGit', () => {
  let scratch: string;

  beforeEach(() => {
    scratch = makeScratchDir('shared-git-');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('findCurrentBranch', () => {
    it('returns the checked-out branch name', async () => {
      git('init', '--quiet', '--initial-branch=feature/x');

      await expect(realGit.findCurrentBranch(scratch)).resolves.toBe('feature/x');
    });

    it('returns an empty string on a detached HEAD', async () => {
      git('init', '--quiet', '--initial-branch=main');
      git(
        '-c',
        'user.email=test@example.com',
        '-c',
        'user.name=Test',
        'commit',
        '--quiet',
        '--allow-empty',
        '--message',
        'seed',
      );
      git('checkout', '--quiet', '--detach');

      await expect(realGit.findCurrentBranch(scratch)).resolves.toBe('');
    });

    it('throws outside a repository', async () => {
      await expect(realGit.findCurrentBranch(scratch)).rejects.toThrow(/not a git repository/);
    });
  });

  describe('findMainWorktree', () => {
    it('returns the checkout from its main worktree', async () => {
      const repo = initRepo('my-repo');

      await expect(realGit.findMainWorktree(repo)).resolves.toBe(repo);
    });

    it('returns the main checkout from a linked worktree', async () => {
      const repo = initRepo('my-repo');
      const linked = path.join(scratch, '2');
      gitIn(repo, 'worktree', 'add', '--quiet', linked, '-b', 'linked');

      await expect(realGit.findMainWorktree(linked)).resolves.toBe(repo);
    });

    it("returns a submodule's checkout, not its name, from the checkout and a linked worktree", async () => {
      const source = initRepo('source');
      const superproject = initRepo('super');
      gitIn(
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
      const linked = path.join(scratch, '7');
      gitIn(checkout, 'worktree', 'add', '--quiet', linked, '-b', 'linked');

      await expect(realGit.findMainWorktree(checkout)).resolves.toBe(checkout);
      await expect(realGit.findMainWorktree(linked)).resolves.toBe(checkout);
    });

    it("returns a bare repository's own directory", async () => {
      const bare = path.join(scratch, 'repo.git');
      git('init', '--quiet', '--bare', bare);

      await expect(realGit.findMainWorktree(bare)).resolves.toBe(bare);
    });

    it('returns the parent of a bare repository kept in a hidden directory beside its worktrees', async () => {
      const source = initRepo('source');
      const project = path.join(scratch, 'proj');
      git('clone', '--quiet', '--bare', source, path.join(project, '.bare'));
      await writeFile(path.join(project, '.git'), 'gitdir: ./.bare\n');
      const linked = path.join(project, 'main-wt');
      gitIn(project, 'worktree', 'add', '--quiet', linked, 'main');

      await expect(realGit.findMainWorktree(linked)).resolves.toBe(project);
    });

    it('returns undefined outside a repository', async () => {
      await expect(realGit.findMainWorktree(scratch)).resolves.toBeUndefined();
    });
  });

  describe('listRemotes and findRemoteUrl', () => {
    it('lists the remotes and returns a remote URL', async () => {
      git('init', '--quiet');
      git('remote', 'add', 'upstream', 'git@github.com:owner/upstream.git');
      git('remote', 'add', 'origin', 'git@github.com:owner/repo.git');

      await expect(realGit.listRemotes(scratch)).resolves.toStrictEqual(['origin', 'upstream']);
      await expect(realGit.findRemoteUrl(scratch, 'upstream')).resolves.toBe('git@github.com:owner/upstream.git');
    });

    it('returns an empty list in a repository without any remotes', async () => {
      git('init', '--quiet');

      await expect(realGit.listRemotes(scratch)).resolves.toStrictEqual([]);
    });

    it('throws for a remote that does not exist', async () => {
      git('init', '--quiet');

      await expect(realGit.findRemoteUrl(scratch, 'origin')).rejects.toThrow(/No such remote/);
    });

    it('throws outside a repository', async () => {
      await expect(realGit.listRemotes(scratch)).rejects.toThrow(/not a git repository/);
    });
  });

  describe('findTopLevel', () => {
    it('returns the root from a subdirectory', async () => {
      git('init', '--quiet');
      const subdir = path.join(scratch, 'packages', 'nested');
      await mkdir(subdir, { recursive: true });

      expect(realGit.findTopLevel(subdir)).toStrictEqual({ root: scratch });
    });

    it('quotes git outside a repository', () => {
      expect(realGit.findTopLevel(scratch)).toStrictEqual({ failure: expect.stringMatching(/^fatal:/) });
    });

    it('names the unreadable repository rather than an absent one', () => {
      git('init', '--quiet');
      // `GIT_DIR` points nowhere while `scratch` is a healthy repository, which is the shape produced by
      // a sandboxed nested `git`: The repository is present and git refuses to read it.
      vi.stubEnv('GIT_DIR', '/nonexistent/x');

      expect(realGit.findTopLevel(scratch)).toStrictEqual({
        failure: expect.stringMatching(/not a git repository: '\/nonexistent\/x'/),
      });
    });
  });

  // region | Helpers

  /** Runs git in the scratch directory. */
  function git(...args: string[]): void {
    gitIn(scratch, ...args);
  }

  /** Runs git in the given directory. */
  function gitIn(dir: string, ...args: string[]): void {
    execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  }

  /** Creates a repository with one commit in a subdirectory of the scratch directory and returns its path. */
  function initRepo(name: string): string {
    const dir = path.join(scratch, name);
    git('init', '--quiet', '--initial-branch=main', dir);
    gitIn(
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

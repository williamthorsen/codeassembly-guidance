import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import { createScratchRepo } from '../scratch-repo.ts';

describe(createScratchRepo, () => {
  it('commits the files on main, checks out the branch, and records the origin without fetching', () => {
    const dir = makeDir();

    createScratchRepo(dir, {
      branch: 'add-widget-export',
      origin: 'https://github.com/example-org/example-repo.git',
      files: { '.agents/preferences.yaml': 'project:\n  slug: demo\n' },
    });

    expect(git(dir, 'branch', '--show-current')).toBe('add-widget-export');
    expect(git(dir, 'remote', 'get-url', 'origin')).toBe('https://github.com/example-org/example-repo.git');
    expect(git(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD')).toBe('refs/remotes/origin/main');
    expect(git(dir, 'ls-files')).toBe('.agents/preferences.yaml');
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8')).toContain('.claude/');
  });

  it('stays on main without a remote', () => {
    const dir = makeDir();

    createScratchRepo(dir, { branch: 'main', origin: null, files: {} });

    expect(git(dir, 'branch', '--show-current')).toBe('main');
    expect(git(dir, 'remote')).toBe('');
  });
});

// region | Helpers

/** Runs git in `dir` and returns its trimmed stdout. */
function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
}

/** Returns a scratch directory for one repository. */
function makeDir(): string {
  const { dir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-repo-' }));
  return path.join(dir, 'repo');
}

// endregion | Helpers

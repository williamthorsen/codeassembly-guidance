import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { Scenario } from './scenario.ts';

/** The branch that a scratch repository's first commit is on, and that its fictional origin reports as default. */
export const DEFAULT_BRANCH = 'main';

/** The paths that a harness adapter places in a scratch repository, which git ignores there. */
const HARNESS_EXCLUDES = ['.claude/', '.rovo/'];

/**
 * Creates a scenario's repository in `dir`: its files in one commit on `main`, its branch checked out, and, when the
 * scenario has an origin, a remote whose `main` and `HEAD` exist as remote-tracking refs without any fetch.
 */
export function createScratchRepo(dir: string, repo: Scenario['repo']): void {
  mkdirSync(dir, { recursive: true });
  for (const [relativePath, content] of Object.entries(repo.files)) {
    const filePath = path.join(dir, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, content);
  }

  function git(...args: string[]): void {
    execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', env: GIT_ENV });
  }
  git('init', '--quiet', `--initial-branch=${DEFAULT_BRANCH}`);
  appendFileSync(path.join(dir, '.git', 'info', 'exclude'), `${HARNESS_EXCLUDES.join('\n')}\n`);
  git('add', '--all');
  git('commit', '--quiet', '--allow-empty', '--message', 'Initial commit');
  if (repo.origin !== null) {
    git('remote', 'add', 'origin', repo.origin);
    git('update-ref', `refs/remotes/origin/${DEFAULT_BRANCH}`, 'HEAD');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${DEFAULT_BRANCH}`);
  }
  if (repo.branch !== DEFAULT_BRANCH) git('switch', '--quiet', '--create', repo.branch);
}

// region | Helpers

/** An environment for the commits that set up a repository, independent of the caller's git configuration. */
const GIT_ENV: NodeJS.ProcessEnv = {
  PATH: process.env['PATH'] ?? '',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'skill-replay',
  GIT_AUTHOR_EMAIL: 'skill-replay@example.invalid',
  GIT_COMMITTER_NAME: 'skill-replay',
  GIT_COMMITTER_EMAIL: 'skill-replay@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

// endregion | Helpers

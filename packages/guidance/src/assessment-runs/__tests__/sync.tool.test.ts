import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { realGitRunner, syncRecord } from '../sync.ts';

describe('syncRecord with the real git runner', () => {
  it('commits only the record, leaving another staged change staged, and pushes', () => {
    const { store } = makeStoreFixture();
    writeFileSync(path.join(store, 'notes.md'), 'staged, not part of the record\n');
    git(store, 'add', 'notes.md');
    const file = writeRecord(store);

    expect(syncRecord({ storePath: store, file, title: 'content: record' }, realGitRunner)).toEqual({
      committed: true,
      pushed: true,
    });
    expect(git(store, 'show', '--name-only', '--format=', '@{u}')).toBe('content/assessment-runs/r.json');
    expect(git(store, 'status', '--porcelain')).toBe('A  notes.md');
  });

  it('rebases onto a remote that another clone moved, then pushes', () => {
    const { store, other } = makeStoreFixture();
    writeFileSync(path.join(other, 'elsewhere.md'), 'another machine\n');
    git(other, 'add', 'elsewhere.md');
    git(other, 'commit', '--quiet', '--message', 'content: other');
    git(other, 'push', '--quiet');
    writeFileSync(path.join(store, 'untracked.md'), 'does not block the rebase\n');
    const file = writeRecord(store);

    expect(syncRecord({ storePath: store, file, title: 'content: record' }, realGitRunner)).toEqual({
      committed: true,
      pushed: true,
    });
    expect(git(store, 'log', '--format=%s', '-2', '@{u}').split('\n')).toEqual(['content: record', 'content: other']);
  });
});

// region | Helpers

/** Runs git in `cwd` and returns its trimmed stdout. */
function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Creates a bare remote with one commit and two clones of it, each with a fixed identity and maintenance disabled. */
function makeStoreFixture(): { store: string; other: string } {
  const root = makeScratchDir('assessment-runs-sync-');
  const remote = path.join(root, 'remote.git');
  git(root, 'init', '--quiet', '--bare', '--initial-branch=main', remote);
  const [store = '', other = ''] = ['store', 'other'].map((name) => {
    const clone = path.join(root, name);
    git(root, 'clone', '--quiet', remote, clone);
    for (const [key, value] of [
      ['user.email', 'test@example.com'],
      ['user.name', 'Test'],
      ['gc.auto', '0'],
      ['maintenance.auto', 'false'],
      ['commit.gpgsign', 'false'],
    ]) {
      git(clone, 'config', key ?? '', value ?? '');
    }
    return clone;
  });
  git(store, 'checkout', '--quiet', '-B', 'main');
  git(store, 'commit', '--quiet', '--allow-empty', '--message', 'Initial commit');
  git(store, 'push', '--quiet', '--set-upstream', 'origin', 'main');
  git(other, 'pull', '--quiet', 'origin', 'main');
  git(other, 'branch', '--quiet', '--set-upstream-to=origin/main');
  return { store, other };
}

/** Writes an empty record file under the store and returns its path. */
function writeRecord(store: string): string {
  const file = path.join(store, 'content', 'assessment-runs', 'r.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '{}\n');
  return file;
}

// endregion | Helpers

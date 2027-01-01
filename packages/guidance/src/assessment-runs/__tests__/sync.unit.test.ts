import { describe, expect, it } from 'vitest';

import { type GitResult, type GitRunner, syncRecord } from '../sync.ts';

const INPUT = { storePath: '/kb/content', file: '/kb/content/assessment-runs/r.json', title: 'content: record' };
const OK: GitResult = { ok: true, stdout: '' };

describe(syncRecord, () => {
  it('commits only the record file, then pushes when the upstream is not ahead', () => {
    const { git, calls } = makeFakeGit({ 'rev-list': { ok: true, stdout: '0' } });
    expect(syncRecord(INPUT, git)).toEqual({ committed: true, pushed: true });
    expect(calls).toContainEqual([
      'commit',
      '--quiet',
      '--message',
      'content: record',
      '--',
      'content/assessment-runs/r.json',
    ]);
    expect(calls.map((args) => args[0])).not.toContain('rebase');
  });

  it('rebases onto an upstream that is ahead when the tree is clean', () => {
    const { git, calls } = makeFakeGit({ 'rev-list': { ok: true, stdout: '2' } });
    expect(syncRecord(INPUT, git)).toEqual({ committed: true, pushed: true });
    expect(calls).toContainEqual(['rebase', '--quiet', '@{u}']);
  });

  it('stops before rebasing a tree with uncommitted changes', () => {
    const { git, calls } = makeFakeGit({
      'rev-list': { ok: true, stdout: '1' },
      status: { ok: true, stdout: ' M notes.md' },
    });
    expect(syncRecord(INPUT, git)).toEqual({ committed: true, pushed: false, step: 'rebase', reason: 'dirty-tree' });
    expect(calls.map((args) => args[0])).not.toContain('push');
  });

  it('aborts a rebase that fails and reports it', () => {
    const { git, calls } = makeFakeGit({
      'rev-list': { ok: true, stdout: '1' },
      rebase: { ok: false, message: 'CONFLICT' },
    });
    expect(syncRecord(INPUT, git)).toMatchObject({
      committed: true,
      pushed: false,
      step: 'rebase',
      detail: 'CONFLICT',
    });
    expect(calls).toContainEqual(['rebase', '--abort']);
  });

  it('reports a store outside a repository, a branch without an upstream, and a rejected push', () => {
    const outside = makeFakeGit({ 'rev-parse --show-toplevel': { ok: false, message: 'not a git repository' } });
    const noUpstream = makeFakeGit({ 'rev-parse --abbrev-ref': { ok: false, message: 'no upstream' } });
    const rejected = makeFakeGit({ 'rev-list': { ok: true, stdout: '0' }, push: { ok: false, message: 'rejected' } });
    expect(syncRecord(INPUT, outside.git)).toEqual({ committed: false, pushed: false, reason: 'not-a-repository' });
    expect(syncRecord(INPUT, noUpstream.git)).toEqual({ committed: true, pushed: false, reason: 'no-upstream' });
    expect(syncRecord(INPUT, rejected.git)).toEqual({
      committed: true,
      pushed: false,
      step: 'push',
      reason: 'failed',
      detail: 'rejected',
    });
  });

  it('reports a failed commit as not committed', () => {
    const { git } = makeFakeGit({ commit: { ok: false, message: 'hook failed' } });
    expect(syncRecord(INPUT, git)).toEqual({
      committed: false,
      pushed: false,
      step: 'commit',
      reason: 'failed',
      detail: 'hook failed',
    });
  });
});

// region | Helpers

/**
 * Builds a git runner that answers from `answers`, keyed by the longest matching prefix of the joined arguments, and
 * records each call. `rev-parse --show-toplevel` answers `/kb` unless overridden; every other call succeeds silently.
 */
function makeFakeGit(answers: Record<string, GitResult>): { git: GitRunner; calls: string[][] } {
  const calls: string[][] = [];
  const table: Record<string, GitResult> = { 'rev-parse --show-toplevel': { ok: true, stdout: '/kb' }, ...answers };
  const git: GitRunner = (_cwd, args) => {
    calls.push([...args]);
    const joined = args.join(' ');
    const key = Object.keys(table)
      .filter((prefix) => joined.startsWith(prefix))
      .toSorted((a, b) => b.length - a.length)[0];
    return key === undefined ? OK : (table[key] ?? OK);
  };
  return { git, calls };
}

// endregion | Helpers

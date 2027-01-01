/**
 * Commits a new record file in the store's repository and pushes it, so that the record reaches the store's other
 * clones. Every git call goes through an injected runner.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isRecord } from '../lib/type-guards.ts';

/** The outcome of one git call: its trimmed stdout, or git's message when it exits non-zero. */
export type GitResult = { ok: true; stdout: string } | { ok: false; message: string };

/** Runs git with `args` in `cwd`. */
export type GitRunner = (cwd: string, args: readonly string[]) => GitResult;

/** The git step at which a sync stopped. */
export type SyncStep = 'commit' | 'fetch' | 'rebase' | 'push';

/** What the sync did, and where and why it stopped when it did not push. */
export interface SyncResult {
  committed: boolean;
  pushed: boolean;
  step?: SyncStep;
  reason?: 'not-a-repository' | 'no-upstream' | 'dirty-tree' | 'failed';
  /** Git's message for a failed step. */
  detail?: string;
}

/** What a refresh of the store did, and where and why it stopped when it did not fast-forward. */
export interface RefreshResult {
  refreshed: boolean;
  step?: 'fetch' | 'merge';
  reason?: 'not-a-repository' | 'no-upstream' | 'failed';
  /** Git's message for a failed step. */
  detail?: string;
}

/** Runs the real git with terminal prompts disabled, so that a credential prompt fails rather than waits. */
export const realGitRunner: GitRunner = (cwd, args) => {
  try {
    const stdout = execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: stdout.trim() };
  } catch (error) {
    return { ok: false, message: describeGitFailure(error) };
  }
};

/**
 * Commits only `file`, so that other changes in the store stay as they are, then fetches, rebases onto the upstream
 * when it is ahead and the tree is clean, and pushes. Each step runs only when the one before it succeeded, and a
 * failure leaves the file and any commit in place.
 */
export function syncRecord(input: { storePath: string; file: string; title: string }, git: GitRunner): SyncResult {
  const topLevel = git(input.storePath, ['rev-parse', '--show-toplevel']);
  if (!topLevel.ok) return { committed: false, pushed: false, reason: 'not-a-repository' };
  const root = topLevel.stdout;
  const relative = path.relative(root, input.file);

  const added = git(root, ['add', '--', relative]);
  const committed = added.ok ? git(root, ['commit', '--quiet', '--message', input.title, '--', relative]) : added;
  if (!committed.ok) return fail(false, 'commit', committed.message);

  if (!git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok) {
    return { committed: true, pushed: false, reason: 'no-upstream' };
  }

  const fetched = git(root, ['fetch', '--quiet']);
  if (!fetched.ok) return fail(true, 'fetch', fetched.message);

  const behind = git(root, ['rev-list', '--count', 'HEAD..@{u}']);
  if (!behind.ok) return fail(true, 'rebase', behind.message);
  if (behind.stdout !== '0') {
    const status = git(root, ['status', '--porcelain', '--untracked-files=no']);
    if (!status.ok) return fail(true, 'rebase', status.message);
    if (status.stdout !== '') return { committed: true, pushed: false, step: 'rebase', reason: 'dirty-tree' };
    const rebased = git(root, ['rebase', '--quiet', '@{u}']);
    if (!rebased.ok) {
      git(root, ['rebase', '--abort']);
      return fail(true, 'rebase', rebased.message);
    }
  }

  const pushed = git(root, ['push', '--quiet']);
  if (!pushed.ok) return fail(true, 'push', pushed.message);
  return { committed: true, pushed: true };
}

/**
 * Fetches the store and fast-forwards it to its upstream, so that a reader sees the other clones' records. A store
 * that is not a git work tree, or whose branch has no upstream, is read as it is.
 */
export function refreshStore(storePath: string, git: GitRunner): RefreshResult {
  if (!git(storePath, ['rev-parse', '--show-toplevel']).ok) return { refreshed: false, reason: 'not-a-repository' };
  if (!git(storePath, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok) {
    return { refreshed: false, reason: 'no-upstream' };
  }
  const fetched = git(storePath, ['fetch', '--quiet']);
  if (!fetched.ok) return { refreshed: false, step: 'fetch', reason: 'failed', detail: fetched.message };
  const merged = git(storePath, ['merge', '--ff-only', '--quiet', '@{u}']);
  if (!merged.ok) return { refreshed: false, step: 'merge', reason: 'failed', detail: merged.message };
  return { refreshed: true };
}

// region | Helpers

/** Extracts git's own message from a failed `execFileSync` call, falling back to the thrown error's own text. */
function describeGitFailure(error: unknown): string {
  const stderr = isRecord(error) ? error['stderr'] : undefined;
  if (typeof stderr === 'string' && stderr.trim() !== '') return stderr.trim();
  return describeError(error);
}

/** Builds the result of a failed step. */
function fail(committed: boolean, step: SyncStep, detail: string): SyncResult {
  return { committed, pushed: false, step, reason: 'failed', detail };
}

// endregion | Helpers

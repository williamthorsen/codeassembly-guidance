/** The git queries that the helper makes of a client's clone, behind an adapter so that tests can supply answers. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/** Read-only git queries against one clone. Every path is relative to the clone and `/`-separated. */
export interface CloneGit {
  /** Returns the clone's top-level directory, or undefined when `dir` is not inside a work tree. */
  findTopLevel(dir: string): string | undefined;
  /** Returns the absolute path that git uses for `name` inside the git directory, such as `info/exclude`. */
  findGitPath(dir: string, name: string): string;
  /** Returns `git status --porcelain` lines, untracked files included and ignored ones not. */
  listStatus(dir: string): string[];
  /** Returns the tracked files and the untracked files that git does not ignore. */
  listFiles(dir: string): string[];
  /** Returns the untracked files that git ignores; a wholly ignored directory is left out. */
  listIgnoredFiles(dir: string): string[];
  /** Returns the untracked paths that git does not ignore, a wholly untracked directory as one `dir/` entry. */
  listUntracked(dir: string): string[];
  /** Returns the tracked files that differ from `HEAD`, staged or not. */
  listChangedTracked(dir: string): string[];
  isIgnored(dir: string, file: string): boolean;
  isTracked(dir: string, file: string): boolean;
}

/** The adapter that runs the git binary. */
export const realCloneGit: CloneGit = {
  findTopLevel(dir) {
    const result = runGit(dir, ['rev-parse', '--show-toplevel']);
    return result.status === 0 ? result.stdout.trim() : undefined;
  },
  findGitPath(dir, name) {
    return path.resolve(dir, readGit(dir, ['rev-parse', '--git-path', name]).trim());
  },
  listStatus(dir) {
    return readGit(dir, ['status', '--porcelain']).split('\n').filter(Boolean);
  },
  listFiles(dir) {
    return [...new Set(splitNul(readGit(dir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])))];
  },
  listIgnoredFiles(dir) {
    const listing = readGit(dir, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']);
    return splitNul(listing).filter((entry) => !entry.endsWith('/'));
  },
  listUntracked(dir) {
    return splitNul(
      readGit(dir, ['ls-files', '-z', '--others', '--exclude-standard', '--directory', '--no-empty-directory']),
    );
  },
  listChangedTracked(dir) {
    return splitNul(readGit(dir, ['diff', '-z', '--name-only', 'HEAD']));
  },
  isIgnored(dir, file) {
    return runGit(dir, ['check-ignore', '--quiet', '--', file]).status === 0;
  },
  isTracked(dir, file) {
    return runGit(dir, ['ls-files', '--error-unmatch', '--', file]).status === 0;
  },
};

// region | Helpers

/** Runs git and returns its stdout, throwing with git's stderr on a non-zero exit. */
function readGit(dir: string, args: readonly string[]): string {
  const result = runGit(dir, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

/** Runs git in a directory, throwing only when git could not be started. */
function runGit(dir: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (result.error !== undefined) {
    throw result.error;
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Splits NUL-separated git output into its entries. */
function splitNul(text: string): string[] {
  return text.split('\0').filter(Boolean);
}

// endregion | Helpers

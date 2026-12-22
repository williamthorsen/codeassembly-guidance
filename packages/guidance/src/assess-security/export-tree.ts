import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { CommandError } from './command-error.ts';
import { findMainWorktree } from './main-worktree.ts';
import type { ExportRecord } from './schemas.ts';

/** The git operations that `export` performs, injected so that tests can replace them. */
export interface ExportDependencies {
  /** Runs `git -C root` with `args` and returns its stdout, throwing on a non-zero exit. */
  git(args: readonly string[], root: string): string;
  /** Extracts the scoped paths of the commit `sha` into the directory `out`, which exists and is empty. */
  archive(root: string, sha: string, scope: readonly string[], out: string): void;
}

/** Options of one export. */
export interface ExportOptions {
  root: string;
  commit: string;
  scope: readonly string[];
  exclude: readonly string[];
  out: string;
}

/** The adapter that runs git and tar. */
export const realExportDependencies: ExportDependencies = {
  git(args, root) {
    const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (result.error !== undefined) throw result.error;
    if (result.status !== 0) throw new Error(`git ${args[0] ?? ''} failed: ${result.stderr.trim()}`);
    return result.stdout;
  },
  archive(root, sha, scope, out) {
    const archived = spawnSync('git', ['-C', root, 'archive', '--format=tar', sha, '--', ...scope], {
      maxBuffer: 4 * 1024 * 1024 * 1024,
    });
    if (archived.error !== undefined) throw archived.error;
    if (archived.status !== 0) throw new Error(`git archive failed: ${archived.stderr.toString().trim()}`);
    const extracted = spawnSync('tar', ['-x', '-f', '-', '-C', out], { input: archived.stdout });
    if (extracted.error !== undefined) throw extracted.error;
    if (extracted.status !== 0) throw new Error(`tar failed: ${extracted.stderr.toString().trim()}`);
  },
};

/**
 * Exports the commit's tree, limited to the scope, into `out`, then deletes the excluded files. Returns the record that
 * the run keeps: the resolved SHA, the reviewed repository's name, and the sorted list of exported files.
 */
export function exportTree(options: ExportOptions, dependencies: ExportDependencies): ExportRecord {
  const { root, out } = options;
  if (existsSync(out) && readdirSync(out).length > 0) {
    throw new CommandError('invalid-args', `--out must be empty or absent: ${out}`);
  }
  for (const scopePath of options.scope) {
    if (path.isAbsolute(scopePath) || scopePath.split(/[\\/]/).includes('..')) {
      throw new CommandError('invalid-args', `--scope must be relative to the repository root: ${scopePath}`);
    }
  }

  let sha: string;
  try {
    sha = dependencies.git(['rev-parse', '--verify', `${options.commit}^0`], root).trim();
  } catch (error) {
    throw new CommandError('git-failed', `could not resolve ${options.commit}: ${describeError(error)}`);
  }

  mkdirSync(out, { recursive: true });
  try {
    dependencies.archive(root, sha, options.scope, out);
  } catch (error) {
    throw new CommandError('git-failed', describeError(error));
  }

  const files: string[] = [];
  for (const file of listFiles(out)) {
    if (options.exclude.some((glob) => path.matchesGlob(file, glob))) {
      rmSync(path.join(out, file));
    } else {
      files.push(file);
    }
  }
  return {
    commit: sha,
    root,
    repository: path.basename(findMainWorktree(root, (args, cwd) => dependencies.git(args, cwd)) ?? root),
    scope: [...options.scope],
    exclude: [...options.exclude],
    out,
    files: files.toSorted(),
  };
}

// region | Helpers

/** Lists the files under `directory` recursively, as POSIX paths relative to it. */
function listFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

// endregion | Helpers

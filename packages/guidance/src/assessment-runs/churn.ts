/**
 * The `churn` measurement: the lines changed in a scope since a base commit, over the scope's line count at `HEAD`,
 * and the pathspecs with which the record probe narrows git to a scope.
 */
import type { SignalMeasurement } from './probe-schema.ts';
import type { GitRunner } from './sync.ts';

/** The SHA of git's empty tree, against which a diff counts every line of a scope. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** What the measurement reads: the clone, its git runner, the scope's paths, the base, and the signal's exclusions. */
export interface ChurnInput {
  cwd: string;
  git: GitRunner;
  paths: readonly string[];
  base: string;
  exclude: readonly string[];
}

/** Builds the pathspecs of a scope's paths with its exclusion globs. */
export function buildPathspecs(scopes: readonly string[], exclude: readonly string[]): string[] {
  return [...scopes, ...exclude.map((pattern) => `:(exclude,glob)${pattern}`)];
}

/**
 * Measures the lines changed in the scope since the base, over the scope's line count at `HEAD`. The first of `paths`
 * is the current path; a path that the scope moved from follows it, so that a renamed file counts only its edits.
 */
export function measureChurn({ cwd, git, paths, base, exclude }: ChurnInput): SignalMeasurement {
  const changed = sumNumstat(
    git(cwd, ['diff', '--numstat', '--find-renames', base, 'HEAD', '--', ...buildPathspecs(paths, exclude)]),
    'both',
  );
  if (typeof changed === 'string') return { value: null, detail: changed };
  const size = sumNumstat(
    git(cwd, ['diff', '--numstat', EMPTY_TREE, 'HEAD', '--', ...buildPathspecs(paths.slice(0, 1), exclude)]),
    'added',
  );
  if (typeof size === 'string') return { value: null, detail: size };
  if (size === 0) return { value: null, detail: 'the scope has no lines to measure' };
  return { value: changed / size, detail: `${changed} of ${size} lines changed` };
}

// region | Helpers

/** Sums a `--numstat` result's added lines, or added plus deleted; returns git's message when the call failed. */
function sumNumstat(result: ReturnType<GitRunner>, columns: 'added' | 'both'): number | string {
  if (!result.ok) return result.message;
  let total = 0;
  for (const line of result.stdout.split('\n')) {
    const [added, deleted] = line.split('\t', 2);
    if (added === undefined || deleted === undefined) continue;
    total += toCount(added) + (columns === 'both' ? toCount(deleted) : 0);
  }
  return total;
}

/** Parses a numstat column, counting a binary file's `-` as zero. */
function toCount(column: string): number {
  return /^\d+$/.test(column) ? Number.parseInt(column, 10) : 0;
}

// endregion | Helpers

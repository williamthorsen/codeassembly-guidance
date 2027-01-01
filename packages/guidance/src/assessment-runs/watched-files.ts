/**
 * The `watched-files` measurement: the files that a signal's `include` globs match, inside a scope, that changed
 * since a base commit.
 */
import type { ProbeSignalConfig, SignalMeasurement } from './probe-schema.ts';
import type { GitRunner } from './sync.ts';

/** The most changed watched files that a measurement's detail names. */
const SHOWN = 5;

/** What the measurement reads: the clone, its git runner, the scope's paths, the base, and the signal's globs. */
export interface WatchedFilesInput {
  cwd: string;
  git: GitRunner;
  paths: readonly string[];
  base: string;
  signal: ProbeSignalConfig | undefined;
}

/**
 * Counts the watched files inside the scope's paths that changed since the base, naming the first few. Git ORs
 * positive pathspecs, so only the globs go to git and the scope filter runs here.
 */
export function measureWatchedFiles({ cwd, git, paths, base, signal }: WatchedFilesInput): SignalMeasurement {
  const include = signal?.include ?? [];
  if (include.length === 0) return { value: null, detail: 'the signal does not declare any watched paths' };
  const diff = git(cwd, [
    'diff',
    '--name-only',
    '-z',
    '--find-renames',
    base,
    'HEAD',
    '--',
    ...include.map((pattern) => `:(glob)${pattern}`),
    ...(signal?.exclude ?? []).map((pattern) => `:(exclude,glob)${pattern}`),
  ]);
  if (!diff.ok) return { value: null, detail: diff.message };
  const prefixes = paths.map((scope) => `${scope.replace(/\/+$/, '')}/`);
  const changed = [...new Set(diff.stdout.split('\0').filter((file) => file !== ''))]
    .filter((file) => paths.includes('.') || prefixes.some((prefix) => file.startsWith(prefix)))
    .toSorted();
  if (changed.length === 0) return { value: 0 };
  const shown = changed.slice(0, SHOWN).join(', ');
  const rest = changed.length - SHOWN;
  return { value: changed.length, detail: rest > 0 ? `${shown}, and ${rest} more` : shown };
}

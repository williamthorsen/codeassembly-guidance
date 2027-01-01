/**
 * The default probe: measures each scope against its newest record in the store, computing churn, age, changed
 * rulebook versions, and changed watched files against the clone's `HEAD`.
 */
import { WATCHED_FILES } from './policy.ts';
import {
  PROBE_VERSION,
  type ProbeOutput,
  type ProbeRequest,
  type ProbeScope,
  type ProbeWarning,
  type SignalMeasurement,
} from './probe-schema.ts';
import type { AssessmentRun } from './schema.ts';
import type { ScopeRecords } from './store.ts';
import type { GitRunner } from './sync.ts';
import { measureWatchedFiles } from './watched-files.ts';

/** The SHA of git's empty tree, against which a diff counts every line of a scope. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

const DAY_MS = 86_400_000;

/** The signals that the record probe measures against the record's base commit. */
const BASE_SIGNALS: ReadonlySet<string> = new Set(['age', 'churn', WATCHED_FILES]);

/** The suffix that makes `git cat-file -e` require the object to be a commit. */
const PEEL_TO_COMMIT = '^{commit}';

/** Everything the record probe reads, injected so that tests can supply fixtures. */
export interface RecordProbeInput {
  request: ProbeRequest;
  records: readonly ScopeRecords[];
  currentRulebooks: ReadonlyMap<string, string | null>;
  now: Date;
  git: GitRunner;
}

/**
 * Runs the record probe over the request's scopes and every recorded scope. A recorded scope that is missing at `HEAD`
 * and whose files moved is reported under its current path, from the newer of its record and the current path's own.
 */
export function runRecordProbe(input: RecordProbeInput): ProbeOutput {
  const { request, records } = input;
  const warnings: ProbeWarning[] = [];
  const targets = resolveTargets(records, input, warnings);
  const scopes = [...new Set([...request.scopes, ...targets.keys()])].toSorted();
  const output: ProbeScope[] = [];
  for (const scope of scopes) {
    const target = targets.get(scope);
    const readWarnings = target?.readWarnings ?? [];
    for (const message of readWarnings) warnings.push({ scope, message });
    output.push(probeScope(scope, target, input, warnings));
  }
  return { probeVersion: PROBE_VERSION, kind: request.kind, repository: request.repository, scopes: output, warnings };
}

// region | Helpers

/** A recorded scope as the probe measures it, under the path at which its code is now. */
interface ProbeTarget {
  record: AssessmentRun | undefined;
  readWarnings: readonly string[];
  /** Present when the record was taken at another path: that path, and the base resolved while following it. */
  move?: { from: string; base: string; baseWarnings: ProbeWarning[] };
  /** The warning for a scope that is missing at `HEAD`, when it is more specific than the default. */
  missingMessage?: string;
}

/** The outcome of following a missing scope's files from its record's base to `HEAD`. */
type MoveResolution =
  { ok: true; path: string; base: string; baseWarnings: ProbeWarning[] } | { ok: false; message?: string };

/** Counts the paths inside a scope, each starting with `/`, that exist under `directory` at `HEAD`. */
function countPresent(directory: string, inner: readonly string[], input: RecordProbeInput): number {
  const listed = input.git(input.request.repositoryPath, [
    'ls-tree',
    '-r',
    '-z',
    '--name-only',
    'HEAD',
    '--',
    directory,
  ]);
  if (!listed.ok) return 0;
  const present = new Set(splitNul(listed.stdout).map((file) => file.slice(directory.length)));
  return inner.filter((suffix) => present.has(suffix)).length;
}

/** Resolves the commit against which a record's scope is measured, warning when it falls back to the record's time. */
function findBase(
  record: AssessmentRun,
  input: RecordProbeInput,
  scope: string,
  warnings: ProbeWarning[],
): string | undefined {
  const cwd = input.request.repositoryPath;
  if (record.commit !== undefined && input.git(cwd, ['cat-file', '-e', `${record.commit}${PEEL_TO_COMMIT}`]).ok) {
    return record.commit;
  }
  const before = input.git(cwd, ['rev-list', '-1', `--before=${record.time}`, 'HEAD']);
  const fallback = before.ok && before.stdout !== '' ? before.stdout : undefined;
  if (record.commit === undefined) {
    warnings.push({ scope, message: `the record has no commit; measuring from the last commit before ${record.time}` });
  } else {
    warnings.push({
      scope,
      message: `the assessed commit ${record.commit} is not reachable; measuring from the last commit before ${record.time}`,
    });
  }
  if (fallback === undefined)
    warnings.push({ scope, message: `no commit precedes ${record.time}; churn and age are unknown` });
  return fallback;
}

/**
 * Follows a scope to the directory that git's renames from the record's base to `HEAD` point to and that holds, at
 * `HEAD`, more than half of the scope's files at the base under their paths inside the scope. A file edited too much
 * for rename detection still counts once its directory is found; a deleted file counts against the majority.
 */
function followMove(scope: string, record: AssessmentRun, input: RecordProbeInput): MoveResolution {
  const cwd = input.request.repositoryPath;
  const old = scope.replace(/\/+$/, '');
  const baseWarnings: ProbeWarning[] = [];
  const base = findBase(record, input, old, baseWarnings);
  if (base === undefined) return { ok: false };
  const listed = input.git(cwd, ['ls-tree', '-r', '-z', '--name-only', base, '--', old]);
  const inner = listed.ok ? splitNul(listed.stdout).map((file) => file.slice(old.length)) : [];
  if (inner.length === 0) return { ok: false };
  // A pathspec would hide each rename's destination, so the diff covers the whole tree.
  const renames = input.git(cwd, ['diff', '-z', '--name-status', '--find-renames', '--diff-filter=R', base, 'HEAD']);
  if (!renames.ok) return { ok: false };

  const candidates = new Set<string>();
  const tokens = splitNul(renames.stdout);
  for (let index = 0; index + 2 < tokens.length; index += 3) {
    const from = tokens[index + 1] ?? '';
    if (!from.startsWith(`${old}/`)) continue;
    const to = tokens[index + 2] ?? '';
    const suffix = from.slice(old.length);
    if (to.endsWith(suffix)) candidates.add(to.slice(0, -suffix.length));
  }
  candidates.delete(old);
  const ranked = [...candidates]
    .map((candidate): [string, number] => [candidate, countPresent(candidate, inner, input)])
    .filter(([, count]) => count > 0)
    .toSorted(([a, m], [b, n]) => n - m || a.localeCompare(b));
  const [winner, count] = ranked[0] ?? [];
  if (winner === undefined || count === undefined) return { ok: false };
  if (count * 2 <= inner.length) {
    const moved = ranked.map(([candidate, n]) => `${candidate} (${n} of ${inner.length})`).join(', ');
    return {
      ok: false,
      message: `the scope ${scope} does not exist at HEAD; its files moved to ${moved}, with no majority`,
    };
  }
  return { ok: true, path: winner, base, baseWarnings: baseWarnings.map((warning) => ({ ...warning, scope: winner })) };
}

/** Reports whether a commit after the base touched the paths; returns git's message when the call failed. */
function hasCommitSince(scopes: readonly string[], base: string, input: RecordProbeInput): boolean | string {
  const exclude = input.request.signals['age']?.exclude ?? [];
  const count = input.git(input.request.repositoryPath, [
    'rev-list',
    '--count',
    `${base}..HEAD`,
    '--',
    ...pathspecs(scopes, exclude),
  ]);
  if (!count.ok) return count.message;
  return count.stdout !== '0';
}

/**
 * Reports whether a commit after the base changed the paths other than by a pure rename (`R100`); returns git's message
 * when the call failed.
 */
function hasEditSince(scopes: readonly string[], base: string, input: RecordProbeInput): boolean | string {
  const exclude = input.request.signals['age']?.exclude ?? [];
  const log = input.git(input.request.repositoryPath, [
    'log',
    '--find-renames',
    '--format=',
    '--name-status',
    `${base}..HEAD`,
    '--',
    ...pathspecs(scopes, exclude),
  ]);
  if (!log.ok) return log.message;
  // Each line is a status, a tab, and the paths; a commit that edits any file lists a status other than R100.
  const statuses = log.stdout
    .split('\n')
    .map((line) => line.split('\t', 1)[0]?.trim() ?? '')
    .filter((status) => status !== '');
  return statuses.some((status) => status !== 'R100');
}

/** Reports whether record `a` was taken after record `b`. */
function isNewer(a: AssessmentRun | undefined, b: AssessmentRun): boolean {
  return a !== undefined && Date.parse(a.time) > Date.parse(b.time);
}

/**
 * Measures the days since the record, counted only when a commit touched the scope after the base. The first of
 * `scopes` is the current path; when a path that the scope moved from follows it, a commit that only renames files
 * without editing them does not count.
 */
function measureAge(
  scopes: readonly string[],
  base: string,
  record: AssessmentRun,
  input: RecordProbeInput,
): SignalMeasurement {
  const touched = scopes.length > 1 ? hasEditSince(scopes, base, input) : hasCommitSince(scopes, base, input);
  if (typeof touched === 'string') return { value: null, detail: touched };
  if (!touched) return { value: 0, detail: 'no commit touched the scope since the run' };
  return { value: Math.max(0, Math.floor((input.now.getTime() - Date.parse(record.time)) / DAY_MS)) };
}

/**
 * Measures the lines changed in the scope since the base, over the scope's line count at `HEAD`. The first of `scopes`
 * is the current path; a path that the scope moved from follows it, so that a renamed file counts only its edits.
 */
function measureChurn(scopes: readonly string[], base: string, input: RecordProbeInput): SignalMeasurement {
  const exclude = input.request.signals['churn']?.exclude ?? [];
  const cwd = input.request.repositoryPath;
  const changed = sumNumstat(
    input.git(cwd, ['diff', '--numstat', '--find-renames', base, 'HEAD', '--', ...pathspecs(scopes, exclude)]),
    'both',
  );
  if (typeof changed === 'string') return { value: null, detail: changed };
  const size = sumNumstat(
    input.git(cwd, ['diff', '--numstat', EMPTY_TREE, 'HEAD', '--', ...pathspecs(scopes.slice(0, 1), exclude)]),
    'added',
  );
  if (typeof size === 'string') return { value: null, detail: size };
  if (size === 0) return { value: null, detail: 'the scope has no lines to measure' };
  return { value: changed / size, detail: `${changed} of ${size} lines changed` };
}

/** Counts the record's rulebooks whose deployed version differs; unknown when none of them can be compared. */
function measureRulebooks(record: AssessmentRun, current: ReadonlyMap<string, string | null>): SignalMeasurement {
  if (record.rulebooks.length === 0)
    return { value: null, detail: 'the record does not contain any rulebook versions' };
  let compared = 0;
  const changed: string[] = [];
  for (const { slug, version } of record.rulebooks) {
    const now = current.get(slug);
    if (version === null || now === null || now === undefined) continue;
    compared += 1;
    if (now !== version) changed.push(`${slug} ${version} → ${now}`);
  }
  if (compared === 0) return { value: null, detail: 'none of the recorded rulebooks declares a comparable version' };
  return { value: changed.length, ...(changed.length > 0 && { detail: changed.join(', ') }) };
}

/** Measures one of `BASE_SIGNALS` over the scope's paths since the base. */
function measureSinceBase(
  name: string,
  paths: readonly string[],
  base: string,
  record: AssessmentRun,
  input: RecordProbeInput,
): SignalMeasurement {
  if (name === 'churn') return measureChurn(paths, base, input);
  if (name === 'age') return measureAge(paths, base, record, input);
  const signal = input.request.signals[WATCHED_FILES];
  return measureWatchedFiles({ cwd: input.request.repositoryPath, git: input.git, paths, base, signal });
}

/** Builds the pathspecs of a scope's paths with its exclusion globs. */
function pathspecs(scopes: readonly string[], exclude: readonly string[]): string[] {
  return [...scopes, ...exclude.map((pattern) => `:(exclude,glob)${pattern}`)];
}

/** Measures one scope: whether it exists at `HEAD`, its newest record, and each requested signal. */
function probeScope(
  scope: string,
  target: ProbeTarget | undefined,
  input: RecordProbeInput,
  warnings: ProbeWarning[],
): ProbeScope {
  const cwd = input.request.repositoryPath;
  const record = target?.record;
  const move = target?.move;
  const exists = move !== undefined || scope === '.' || input.git(cwd, ['cat-file', '-e', `HEAD:${scope}`]).ok;
  if (!exists) {
    warnings.push({ scope, message: target?.missingMessage ?? `the scope ${scope} does not exist at HEAD` });
    return { scope, exists, lastRecord: record ?? null, signals: {} };
  }
  if (record === undefined) return { scope, exists, lastRecord: null, signals: {} };

  let base: string | undefined;
  if (move === undefined) {
    base = findBase(record, input, scope, warnings);
  } else {
    base = move.base;
    warnings.push(...move.baseWarnings, {
      scope,
      message: `the scope ${move.from} moved to ${scope}; measured from its record at ${move.from}`,
    });
  }
  const paths = move === undefined ? [scope] : [scope, move.from.replace(/\/+$/, '')];
  const signals: Record<string, SignalMeasurement> = {};
  for (const name of Object.keys(input.request.signals)) {
    if (name === 'rulebook-versions') {
      signals[name] = measureRulebooks(record, input.currentRulebooks);
    } else if (BASE_SIGNALS.has(name)) {
      signals[name] =
        base === undefined
          ? { value: null, detail: 'no base commit to measure from' }
          : measureSinceBase(name, paths, base, record, input);
    } else {
      signals[name] = { value: null, detail: `the record probe does not measure ${name}` };
    }
  }
  return { scope, exists, lastRecord: record, ...(move !== undefined && { movedFrom: move.from }), signals };
}

/**
 * Keys each recorded scope by the path at which its code is now. A moved record replaces the current path's own record
 * only when it is newer; the old path then drops out, and its read warnings are reported under it.
 */
function resolveTargets(
  records: readonly ScopeRecords[],
  input: RecordProbeInput,
  warnings: ProbeWarning[],
): Map<string, ProbeTarget> {
  const cwd = input.request.repositoryPath;
  const targets = new Map<string, ProbeTarget>();
  const moved: { scope: string; target: ProbeTarget; path: string }[] = [];
  for (const entry of records) {
    const target: ProbeTarget = { record: entry.newest, readWarnings: entry.warnings };
    const record = entry.newest;
    const missing =
      record !== undefined && entry.scope !== '.' && !input.git(cwd, ['cat-file', '-e', `HEAD:${entry.scope}`]).ok;
    if (!missing) {
      targets.set(entry.scope, target);
      continue;
    }
    const resolution = followMove(entry.scope, record, input);
    if (resolution.ok) {
      const move = { from: entry.scope, base: resolution.base, baseWarnings: resolution.baseWarnings };
      moved.push({ scope: entry.scope, target: { ...target, move }, path: resolution.path });
    } else {
      targets.set(entry.scope, {
        ...target,
        ...(resolution.message !== undefined && { missingMessage: resolution.message }),
      });
    }
  }
  for (const { scope, target, path } of moved) {
    const current = targets.get(path);
    if (current?.record !== undefined && !isNewer(target.record, current.record)) {
      for (const message of target.readWarnings) warnings.push({ scope, message });
      continue;
    }
    if (current !== undefined) {
      const dropped = current.move?.from ?? path;
      for (const message of current.readWarnings) warnings.push({ scope: dropped, message });
    }
    targets.set(path, target);
  }
  return targets;
}

/** Splits NUL-separated git output into its non-empty fields. */
function splitNul(stdout: string): string[] {
  return stdout.split('\0').filter((field) => field !== '');
}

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

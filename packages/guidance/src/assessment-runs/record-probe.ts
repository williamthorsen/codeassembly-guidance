/**
 * The default probe: measures each scope against its newest record in the store, computing churn, age, and changed
 * rulebook versions against the clone's `HEAD`.
 */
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

/** The SHA of git's empty tree, against which a diff counts every line of a scope. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

const DAY_MS = 86_400_000;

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

/** Runs the record probe over the request's scopes and every recorded scope. */
export function runRecordProbe(input: RecordProbeInput): ProbeOutput {
  const { request, records } = input;
  const warnings: ProbeWarning[] = [];
  const byScope = new Map(records.map((entry) => [entry.scope, entry]));
  const scopes = [...new Set([...request.scopes, ...byScope.keys()])].toSorted();
  const output: ProbeScope[] = [];
  for (const scope of scopes) {
    const entry = byScope.get(scope);
    const readWarnings = entry?.warnings ?? [];
    for (const message of readWarnings) warnings.push({ scope, message });
    output.push(probeScope(scope, entry?.newest, input, warnings));
  }
  return { probeVersion: PROBE_VERSION, kind: request.kind, repository: request.repository, scopes: output, warnings };
}

// region | Helpers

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

/** Measures the days since the record, counted only when a commit touched the scope after the base. */
function measureAge(scope: string, base: string, record: AssessmentRun, input: RecordProbeInput): SignalMeasurement {
  const exclude = input.request.signals['age']?.exclude ?? [];
  const count = input.git(input.request.repositoryPath, [
    'rev-list',
    '--count',
    `${base}..HEAD`,
    '--',
    ...pathspecs(scope, exclude),
  ]);
  if (!count.ok) return { value: null, detail: count.message };
  if (count.stdout === '0') return { value: 0, detail: 'no commit touched the scope since the run' };
  return { value: Math.max(0, Math.floor((input.now.getTime() - Date.parse(record.time)) / DAY_MS)) };
}

/** Measures the lines changed in the scope since the base, over the scope's line count at `HEAD`. */
function measureChurn(scope: string, base: string, input: RecordProbeInput): SignalMeasurement {
  const exclude = input.request.signals['churn']?.exclude ?? [];
  const cwd = input.request.repositoryPath;
  const changed = sumNumstat(
    input.git(cwd, ['diff', '--numstat', base, 'HEAD', '--', ...pathspecs(scope, exclude)]),
    'both',
  );
  if (typeof changed === 'string') return { value: null, detail: changed };
  const size = sumNumstat(
    input.git(cwd, ['diff', '--numstat', EMPTY_TREE, 'HEAD', '--', ...pathspecs(scope, exclude)]),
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

/** Builds the pathspecs of a scope with its exclusion globs. */
function pathspecs(scope: string, exclude: readonly string[]): string[] {
  return [scope, ...exclude.map((pattern) => `:(exclude,glob)${pattern}`)];
}

/** Measures one scope: whether it exists at `HEAD`, its newest record, and each requested signal. */
function probeScope(
  scope: string,
  record: AssessmentRun | undefined,
  input: RecordProbeInput,
  warnings: ProbeWarning[],
): ProbeScope {
  const cwd = input.request.repositoryPath;
  const exists = scope === '.' || input.git(cwd, ['cat-file', '-e', `HEAD:${scope}`]).ok;
  if (!exists) {
    warnings.push({ scope, message: `the scope ${scope} does not exist at HEAD` });
    return { scope, exists, lastRecord: record ?? null, signals: {} };
  }
  if (record === undefined) return { scope, exists, lastRecord: null, signals: {} };

  const base = findBase(record, input, scope, warnings);
  const signals: Record<string, SignalMeasurement> = {};
  for (const name of Object.keys(input.request.signals)) {
    if (name === 'rulebook-versions') {
      signals[name] = measureRulebooks(record, input.currentRulebooks);
    } else if (name === 'churn' || name === 'age') {
      if (base === undefined) signals[name] = { value: null, detail: 'no base commit to measure from' };
      else signals[name] = name === 'churn' ? measureChurn(scope, base, input) : measureAge(scope, base, record, input);
    } else {
      signals[name] = { value: null, detail: `the record probe does not measure ${name}` };
    }
  }
  return { scope, exists, lastRecord: record, signals };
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

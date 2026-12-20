/**
 * Records the work item's repo in `thor-jira`'s ledger with one `repo set` call that names no repo, so that
 * `thor-jira` resolves the working directory's repo, and skips when `thor-jira` is not installed.
 */
export async function recordRepo(request: RecordRepoRequest, runThorJira: RunThorJira): Promise<RecordRepoOutcome> {
  const run = await runThorJira(['repo', 'set', request.key]);
  if (run === undefined) {
    return { ok: true, result: { recorded: false, repo: null, skipped: 'thor-jira-not-installed' } };
  }
  if (run.exitCode !== 0) {
    const error = run.stderr.trim() || `thor-jira exited ${String(run.exitCode)}`;
    return { ok: false, result: { error, recorded: false, repo: null } };
  }

  return { ok: true, result: { recorded: true, repo: readRecordedRepo(run.stdout, request.key) ?? null } };
}

/** A record run's result. `ok` is false only when `thor-jira` ran and failed. */
export interface RecordRepoOutcome {
  ok: boolean;
  result: RecordRepoResult;
}

/** What a record run reads: the work item's key. */
export interface RecordRepoRequest {
  key: string;
}

/**
 * The result that a record run prints. `repo` is the name that `thor-jira` recorded, and null when it did not run,
 * failed, or printed a line that does not name the repo.
 */
export type RecordRepoResult =
  | { recorded: true; repo: string | null }
  | { recorded: false; repo: null; skipped: 'thor-jira-not-installed' }
  | { error: string; recorded: false; repo: null };

/** Runs `thor-jira` with the given arguments, without a shell; resolves to undefined when it is not installed. */
export type RunThorJira = (args: readonly string[]) => Promise<ThorJiraResult | undefined>;

/** The exit code and output of one `thor-jira` invocation. */
export interface ThorJiraResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

// region | Helpers

/**
 * Reads the repo from the `Recorded {KEY}: {repo}.` line that `thor-jira repo set` prints, matching the key as
 * `thor-jira` upper-cases it. Returns undefined when no line names a single repo.
 */
function readRecordedRepo(stdout: string, key: string): string | undefined {
  const prefix = `Recorded ${key.toUpperCase()}: `;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(prefix) || !trimmed.endsWith('.')) continue;

    const repo = trimmed.slice(prefix.length, -1);
    if (repo !== '' && !/[\s,]/.test(repo)) return repo;
  }

  return undefined;
}

// endregion | Helpers

/**
 * Derives a repo's name from its remote URL as `thor-jira issue list` does for its default filter: the last path
 * segment, without a trailing slash or `.git`. Returns undefined when the URL does not have a path segment.
 */
export function deriveRepoName(url: string): string | undefined {
  const segment = url
    .replace(/\/+$/, '')
    .split(/[/:]/)
    .at(-1)
    ?.replace(/\.git$/, '');

  return segment === undefined || segment === '' ? undefined : segment;
}

/** Records the work item's repo in `thor-jira`'s ledger with one `repo set` call, skipping when it cannot run. */
export async function recordRepo(request: RecordRepoRequest, runThorJira: RunThorJira): Promise<RecordRepoOutcome> {
  const repo = request.remoteUrl === undefined ? undefined : deriveRepoName(request.remoteUrl);
  if (repo === undefined) {
    return { ok: true, result: { recorded: false, repo: null, skipped: 'no-origin' } };
  }

  const run = await runThorJira(['repo', 'set', request.key, repo]);
  if (run === undefined) {
    return { ok: true, result: { recorded: false, repo, skipped: 'thor-jira-not-installed' } };
  }
  if (run.exitCode !== 0) {
    const error = run.stderr.trim() || `thor-jira exited ${String(run.exitCode)}`;
    return { ok: false, result: { error, recorded: false, repo } };
  }

  return { ok: true, result: { recorded: true, repo } };
}

/** A record run's result. `ok` is false only when `thor-jira` ran and failed. */
export interface RecordRepoOutcome {
  ok: boolean;
  result: RecordRepoResult;
}

/** What a record run reads: the work item's key, and `origin`'s URL, undefined when the repo has no `origin`. */
export interface RecordRepoRequest {
  key: string;
  remoteUrl: string | undefined;
}

/** The result that a record run prints. `repo` is null only when the repo name could not be derived. */
export type RecordRepoResult =
  | { recorded: true; repo: string }
  | { recorded: false; repo: string | null; skipped: 'no-origin' | 'thor-jira-not-installed' }
  | { error: string; recorded: false; repo: string };

/** Runs `thor-jira` with the given arguments, without a shell; resolves to undefined when it is not installed. */
export type RunThorJira = (args: readonly string[]) => Promise<ThorJiraResult | undefined>;

/** The exit code and output of one `thor-jira` invocation. */
export interface ThorJiraResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

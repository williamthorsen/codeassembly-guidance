import type { GhResult } from '../shared/gh.ts';

/** What one part of the delegate produced: the JSON object for stdout, the diagnostics for stderr, and the exit code. */
export interface PartOutcome {
  exitCode: number;
  output: Record<string, unknown>;
  stderr: string;
}

/** Describes a failed `gh` run by its stderr, or by its exit code when stderr is empty. */
export function describeGhFailure(result: GhResult): string {
  const message = result.stderr.trim();
  return message.length > 0 ? message : `gh exited with code ${result.exitCode}`;
}

/** Returns the `--repo` arguments that send a `gh` call to `repo`; empty for the working directory's repository. */
export function listRepoArgs(repo: string | undefined): string[] {
  return repo === undefined ? [] : ['--repo', repo];
}

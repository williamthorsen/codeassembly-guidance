import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { isEnoent, isRecord } from '../lib/type-guards.ts';
import { realGit } from '../shared/git.ts';
import type { ThorJiraResult } from './record-repo.ts';

const execFileAsync = promisify(execFile);

/** Returns the URL of the `origin` remote of the repo at `projectRoot`, or undefined when git cannot supply one. */
export async function readOriginUrl(projectRoot: string): Promise<string | undefined> {
  try {
    return await realGit.findRemoteUrl(projectRoot, 'origin');
  } catch {
    return undefined;
  }
}

/** Runs `thor-jira` without a shell and reports its exit code and output, or undefined when it is not installed. */
export async function runThorJira(args: readonly string[]): Promise<ThorJiraResult | undefined> {
  try {
    const { stderr, stdout } = await execFileAsync('thor-jira', args);
    return { exitCode: 0, stderr, stdout };
  } catch (error) {
    if (isEnoent(error)) {
      return undefined;
    }
    if (
      isRecord(error) &&
      typeof error['code'] === 'number' &&
      typeof error['stderr'] === 'string' &&
      typeof error['stdout'] === 'string'
    ) {
      return { exitCode: error['code'], stderr: error['stderr'], stdout: error['stdout'] };
    }
    throw error;
  }
}

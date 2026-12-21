import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { isEnoent, isRecord } from '../lib/type-guards.ts';
import type { AcliResult } from './create-work-item.ts';
import type { ThorJiraResult } from './record-repo.ts';

const execFileAsync = promisify(execFile);

/** Runs `acli` without a shell and reports its exit code and output; throws when `acli` cannot be started. */
export async function runAcli(args: readonly string[]): Promise<AcliResult> {
  try {
    return await runCommand('acli', args, { maxBuffer: 16_777_216 });
  } catch (error) {
    if (isEnoent(error)) {
      throw new Error('acli is not installed or not on PATH', { cause: error });
    }
    throw error;
  }
}

/**
 * Runs `thor-jira` in `cwd` without a shell and reports its exit code and output, or undefined when it is not
 * installed.
 */
export async function runThorJira(args: readonly string[], cwd: string): Promise<ThorJiraResult | undefined> {
  try {
    return await runCommand('thor-jira', args, { cwd });
  } catch (error) {
    if (isEnoent(error)) {
      return undefined;
    }
    throw error;
  }
}

// region | Helpers

/** Runs `command` without a shell and reports its exit code and output; rethrows a failure without an exit code. */
async function runCommand(
  command: string,
  args: readonly string[],
  options: { cwd?: string; maxBuffer?: number } = {},
): Promise<AcliResult> {
  try {
    const { stderr, stdout } = await execFileAsync(command, args, options);
    return { exitCode: 0, stderr, stdout };
  } catch (error) {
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

// endregion | Helpers

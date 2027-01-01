/**
 * Runs a probe that a policy names as a command: writes the request to its stdin and reads its stdout.
 */
import { spawnSync } from 'node:child_process';

import type { GitResult } from './sync.ts';

/** The longest that one probe command may run before `rank` stops it. */
const PROBE_TIMEOUT_MS = 600_000;

/** Runs `command` with `input` on its stdin. */
export type ProbeCommandRunner = (command: readonly string[], input: string, cwd: string) => GitResult;

/** Runs the real command, reporting a non-zero exit, a signal, or a timeout with the command's stderr. */
export const realProbeCommandRunner: ProbeCommandRunner = (command, input, cwd) => {
  const [executable, ...args] = command;
  if (executable === undefined) return { ok: false, message: 'the probe command is empty' };
  const result = spawnSync(executable, args, { cwd, input, encoding: 'utf8', timeout: PROBE_TIMEOUT_MS });
  if (result.error !== undefined) return { ok: false, message: result.error.message };
  if (result.status !== 0) {
    const cause = result.signal === null ? `exited ${String(result.status)}` : `was stopped by ${result.signal}`;
    const stderr = result.stderr.trim();
    return { ok: false, message: stderr === '' ? `the probe ${cause}` : `the probe ${cause}: ${stderr}` };
  }
  return { ok: true, stdout: result.stdout };
};

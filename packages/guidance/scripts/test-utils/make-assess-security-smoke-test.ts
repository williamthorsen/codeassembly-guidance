import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Returns an invocation of `clock` that starts stage 0 in a fresh run directory, relative to the fixture directory.
 * Exercises the entry point's wiring of the real clock and the run-record write, which the unit tests replace.
 */
export function makeAssessSecuritySmokeTest(): SmokeTestInvocation {
  return {
    args: ['clock', '--run-dir', 'run', '--stage', '0', '--event', 'start'],
    cwd: makeSmokeScratchDir('assess-security-smoke-'),
    assertResult: assertAssessSecuritySmokeResult,
  };
}

// region | Helpers

/** Asserts that stage 0 was started at a valid time. */
function assertAssessSecuritySmokeResult(result: unknown): void {
  if (!isRecord(result) || result['ok'] !== true || result['stage'] !== '0' || result['event'] !== 'start') {
    throw new TypeError(`expected stage 0 to start, got ${JSON.stringify(result)}`);
  }
  if (typeof result['time'] !== 'string' || Number.isNaN(Date.parse(result['time']))) {
    throw new TypeError(`expected an ISO time, got ${JSON.stringify(result['time'])}`);
  }
}

// endregion | Helpers

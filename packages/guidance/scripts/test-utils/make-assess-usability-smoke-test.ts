import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Returns an invocation that renders the sample report file into a scratch directory. Exercises the read → validate →
 * view → render → write pipeline.
 */
export function makeAssessUsabilitySmokeTest(): SmokeTestInvocation {
  const outDir = makeSmokeScratchDir('assess-usability-smoke-');
  const report = fileURLToPath(new URL('../../src/assess-usability/__tests__/fixtures/report.json', import.meta.url));
  return {
    args: ['render', report, '--out', path.join(outDir, 'page.html')],
    assertResult: assertAssessUsabilitySmokeResult,
  };
}

// region | Helpers

/** Asserts that the render produced an ok result at the latest stage of the sample report. */
function assertAssessUsabilitySmokeResult(result: unknown): void {
  if (!isRecord(result)) {
    throw new TypeError('expected object result from assess-usability');
  }
  if (result['ok'] !== true || result['command'] !== 'render' || result['stage'] !== 'developed') {
    throw new Error(`expected an ok render at the developed stage, got ${JSON.stringify(result)}`);
  }
}

// endregion | Helpers

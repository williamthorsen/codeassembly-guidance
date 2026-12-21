import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Returns an invocation of `schema` for the answers kind. Exercises the bundled zod schemas and their JSON Schema
 * conversion, which the unit tests run from source.
 */
export function makeAssessCustomerInsightsSmokeTest(): SmokeTestInvocation {
  return {
    args: ['schema', '--kind', 'answers'],
    cwd: makeSmokeScratchDir('assess-customer-insights-smoke-'),
    assertResult: assertAssessCustomerInsightsSmokeResult,
  };
}

// region | Helpers

/** Asserts that the answers schema was printed as a JSON Schema object. */
function assertAssessCustomerInsightsSmokeResult(result: unknown): void {
  if (!isRecord(result) || result['ok'] !== true || result['kind'] !== 'answers' || !isRecord(result['schema'])) {
    throw new TypeError(`expected the answers schema, got ${JSON.stringify(result)}`);
  }
}

// endregion | Helpers

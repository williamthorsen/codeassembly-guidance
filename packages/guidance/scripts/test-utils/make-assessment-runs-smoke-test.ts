import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Builds an isolated home whose preferences name a registered store outside any git repository, then returns an
 * invocation that records one run in it. Exercises the preference → registry → validate → write pipeline, and the
 * sync's skip for a store that is not a repository.
 */
export function makeAssessmentRunsSmokeTest(): SmokeTestInvocation {
  const home = makeSmokeScratchDir('assessment-runs-home-');
  const storePath = path.join(home, 'store');
  mkdirSync(path.join(home, '.agents'), { recursive: true });
  writeFileSync(path.join(home, '.agents', 'kb.yaml'), `kbs:\n  assessment-records:\n    path: ${storePath}\n`, 'utf8');
  writeFileSync(
    path.join(home, '.agents', 'preferences.yaml'),
    'assessment_records:\n  store: assessment-records\n',
    'utf8',
  );

  return {
    args: [
      'record',
      '--kind',
      'code-health',
      '--repository',
      'owner/repo',
      '--scope',
      'packages/smoke',
      '--ticket',
      'https://github.com/owner/repo/issues/1',
      '--findings',
      path.join(home, 'findings.md'),
      '--findings-count',
      '0',
      '--commit',
      'a'.repeat(40),
      '--time',
      '2027-01-01T00:00:00Z',
    ],
    cwd: home,
    env: { ...process.env, HOME: home },
    assertResult: assertAssessmentRunsSmokeResult,
  };
}

// region | Helpers

/** Asserts that the record was written and that the sync reports the store as outside a repository. */
function assertAssessmentRunsSmokeResult(result: unknown): void {
  if (!isRecord(result) || result['ok'] !== true || typeof result['path'] !== 'string') {
    throw new Error(`expected ok: true with a path, got ${JSON.stringify(result)}`);
  }
  if (!existsSync(result['path'])) {
    throw new Error(`expected the record at ${result['path']}`);
  }
  const sync = result['sync'];
  if (!isRecord(sync) || sync['reason'] !== 'not-a-repository') {
    throw new Error(`expected a sync skipped as not-a-repository, got ${JSON.stringify(sync)}`);
  }
}

// endregion | Helpers

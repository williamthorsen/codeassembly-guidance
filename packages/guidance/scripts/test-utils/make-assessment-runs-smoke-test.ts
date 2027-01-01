import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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
    label: 'record',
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

/** The skills that ship an assessment policy. */
const POLICY_SKILLS = ['assess-code-health', 'assess-security', 'assess-usability'];

/**
 * Builds an isolated home with a registered store and a harness holding every shipped policy, then returns an
 * invocation that ranks an empty set of clones. Exercises policy discovery and validation, the read of the store,
 * and the JSON result of `rank`.
 */
export function makeAssessmentRunsRankSmokeTest(): SmokeTestInvocation {
  const home = makeSmokeScratchDir('assessment-runs-rank-home-');
  mkdirSync(path.join(home, '.agents'), { recursive: true });
  writeFileSync(
    path.join(home, '.agents', 'kb.yaml'),
    `kbs:\n  assessment-records:\n    path: ${path.join(home, 'store')}\n`,
  );
  writeFileSync(path.join(home, '.agents', 'preferences.yaml'), 'assessment_records:\n  store: assessment-records\n');
  for (const skill of POLICY_SKILLS) {
    const skillDir = path.join(home, 'harness', 'skills', skill);
    mkdirSync(skillDir, { recursive: true });
    copyFileSync(
      path.join(import.meta.dirname, '../../content/skills', skill, 'assessment-policy.json'),
      path.join(skillDir, 'assessment-policy.json'),
    );
  }

  return {
    label: 'rank',
    args: ['rank', '--harness-dir', path.join(home, 'harness'), '--json'],
    stdin: '',
    cwd: home,
    env: { ...process.env, HOME: home },
    assertResult: assertRankSmokeResult,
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

/** Asserts that `rank` found the policies and returned an empty ranking without a warning. */
function assertRankSmokeResult(result: unknown): void {
  if (!isRecord(result) || result['ok'] !== true || !Array.isArray(result['entries']) || result['entries'].length > 0) {
    throw new Error(`expected ok: true with no entries, got ${JSON.stringify(result)}`);
  }
  if (!Array.isArray(result['warnings']) || result['warnings'].length > 0) {
    throw new Error(`expected no warnings, got ${JSON.stringify(result['warnings'])}`);
  }
}

// endregion | Helpers

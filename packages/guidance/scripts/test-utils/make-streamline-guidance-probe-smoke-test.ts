import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

const SKILL = 'skills/demo/SKILL.md';

/**
 * Builds a throwaway git repository whose review record states a skill at half its current size, and returns an
 * invocation that probes it. Exercises the request parsing, the record reading, and the deployed-byte measurement in
 * the built bundle, whose real git adapter needs a real repository to list the content root.
 */
export function makeStreamlineGuidanceProbeSmokeTest(): SmokeTestInvocation {
  const clone = makeSmokeScratchDir('streamline-guidance-probe-smoke-');
  execFileSync('git', ['-C', clone, 'init', '--quiet']);
  writeFixtureFile(clone, 'codeassembly-content.yaml', 'format: 2\n');
  writeFixtureFile(clone, SKILL, 'x'.repeat(200));
  writeFixtureFile(
    clone,
    '.agents/streamline-guidance.yaml',
    `declined: []\nreviewed:\n  - file: ${SKILL}\n    reviewed-at: 2026-11-15\n    deployed-bytes: 100\n`,
  );

  return {
    label: 'probe',
    args: ['probe'],
    stdin: JSON.stringify({
      repositoryPath: clone,
      repository: 'owner/repo',
      kind: 'streamline',
      scopes: [],
      signals: { growth: { threshold: 0.25, exclude: [] } },
    }),
    cwd: clone,
    assertResult: assertProbeSmokeResult,
  };
}

// region | Helpers

/** Asserts that the probe measured the skill at double its baseline, which only a working measurement produces. */
function assertProbeSmokeResult(result: unknown): void {
  if (!isRecord(result) || !Array.isArray(result['scopes'])) {
    throw new TypeError(`expected a probe output, got ${JSON.stringify(result)}`);
  }
  const scope: unknown = result['scopes'][0];
  const signals = isRecord(scope) ? scope['signals'] : undefined;
  const growth = isRecord(signals) ? signals['growth'] : undefined;
  if (!isRecord(growth) || growth['value'] !== 1) {
    throw new Error(`expected growth of 1 for a skill at double its baseline, got ${JSON.stringify(result)}`);
  }
}

/** Writes a fixture file under the repository, creating its directory. */
function writeFixtureFile(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content, 'utf8');
}

// endregion | Helpers

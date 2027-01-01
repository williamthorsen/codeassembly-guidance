import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Builds a clone whose sweep record is one rule behind a skill document, and returns an invocation that probes it.
 * Exercises the request parsing, the marker reading, and the record comparison in the built bundle.
 */
export function makeReviseProseProbeSmokeTest(): SmokeTestInvocation {
  const root = makeSmokeScratchDir('revise-prose-probe-smoke-');
  const clone = path.join(root, 'clone');
  const skillDoc = path.join(root, 'SKILL.md');
  mkdirSync(path.join(clone, '.agents'), { recursive: true });
  writeFileSync(skillDoc, '<!-- unit-version: plain-speech 9 -->\n<!-- rule: overused-word 1 -->\n', 'utf8');
  writeFileSync(
    path.join(clone, '.agents', 'revise-prose.yaml'),
    "rules:\n  plain-speech:\n    version: '9'\n    swept-at: 2026-12-27\n    detected: true\n    roots: [.]\nrejections: []\n",
    'utf8',
  );

  return {
    label: 'probe',
    args: ['probe', '--skill-doc', skillDoc],
    stdin: JSON.stringify({
      repositoryPath: clone,
      repository: 'owner/repo',
      kind: 'prose',
      scopes: [],
      signals: { 'rule-versions': { threshold: 1, exclude: [] } },
    }),
    cwd: root,
    assertResult: assertProbeSmokeResult,
  };
}

// region | Helpers

/** Asserts that the probe reported the clone as one rule behind, which only a working comparison produces. */
function assertProbeSmokeResult(result: unknown): void {
  if (!isRecord(result) || !Array.isArray(result['scopes'])) {
    throw new TypeError(`expected a probe output, got ${JSON.stringify(result)}`);
  }
  const scope: unknown = result['scopes'][0];
  const signals = isRecord(scope) ? scope['signals'] : undefined;
  const ruleVersions = isRecord(signals) ? signals['rule-versions'] : undefined;
  if (!isRecord(ruleVersions) || ruleVersions['value'] !== 1) {
    throw new Error(`expected rule-versions to count one rule behind, got ${JSON.stringify(result)}`);
  }
}

// endregion | Helpers

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from './is-record.ts';
import { makeSmokeScratchDir } from './smoke-scratch.ts';
import type { SmokeTestInvocation } from './smoke-test-invocation.ts';

/**
 * Builds a harness directory that contains one declaring skill and one that does not declare, and returns an
 * invocation that scans it. Exercises the frontmatter parse, which the bundle runs through the bundled YAML parser.
 */
export function makeListDirectiveSkillsSmokeTest(): SmokeTestInvocation {
  const root = makeSmokeScratchDir('list-directive-skills-smoke-');
  const harnessDir = path.join(root, '.claude');
  writeSkill(harnessDir, 'audit-licenses', 'name: audit-licenses\npublishes-branch: false');
  writeSkill(harnessDir, 'merge-pr', 'name: merge-pr');

  return {
    args: ['--harness-dir', harnessDir],
    cwd: root,
    env: { HOME: path.join(root, 'home') },
    assertResult: assertListDirectiveSkillsSmokeResult,
  };
}

// region | Helpers

/** Asserts that the scan listed the declaring skill alone. */
function assertListDirectiveSkillsSmokeResult(result: unknown): void {
  if (!isRecord(result) || !Array.isArray(result['skills'])) {
    throw new TypeError('expected an object result with a `skills` list from list-directive-skills');
  }
  const names = result['skills'].map((skill: unknown) => (isRecord(skill) ? skill['name'] : undefined));
  if (names.length !== 1 || names[0] !== 'audit-licenses') {
    throw new Error(`expected skills to name audit-licenses alone, got ${JSON.stringify(result)}`);
  }
}

/** Writes a `SKILL.md` with the given frontmatter under a harness directory's `skills/`. */
function writeSkill(harnessDir: string, name: string, frontmatter: string): void {
  const skillDir = path.join(harnessDir, 'skills', name);
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(path.join(skillDir, 'SKILL.md'), `---\n${frontmatter}\n---\n\n# Skill\n`);
}

// endregion | Helpers

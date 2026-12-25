import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { deploy, type Deployment, restoreHome } from '../deploy.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');

// One deploy of the library at `HEAD` serves every test; deploying the whole declared catalog takes tens of seconds.
describe(deploy, { timeout: 180_000 }, () => {
  let tree: TempTree;
  let deployment: Deployment;

  beforeAll(() => {
    tree = createTempTree({}, { prefix: 'skill-replay-deploy-' });
    deployment = deploy({
      repoRoot: REPO_ROOT,
      ref: 'HEAD',
      skill: 'create-ticket',
      collections: ['atlassian', 'recommended'],
      harness: 'claude',
      workDir: tree.dir,
      nodePath: process.execPath,
    });
  }, 180_000);

  afterAll(() => {
    tree[Symbol.dispose]();
  });

  it('deploys the added skill with its paths rendered', () => {
    const skillPath = path.join(deployment.home, '.claude', 'skills', 'create-ticket', 'SKILL.md');

    const skill = readFileSync(skillPath, 'utf8');

    expect(skill).toContain('<!-- codeassembly-skill:create-ticket -->');
    expect(skill).not.toContain('{harness_home_dir}');
    expect(deployment.sha).toMatch(/^[0-9a-f]{40}$/u);
  });

  it('deploys every helper that the skill runs', () => {
    const skill = readFileSync(path.join(deployment.home, '.claude', 'skills', 'create-ticket', 'SKILL.md'), 'utf8');

    const helpers = new Set(skill.matchAll(/~\/\.claude\/([\w./-]+\.(?:mjs|sh))/gu).map((match) => match[1] ?? ''));

    expect(helpers.size).toBeGreaterThan(0);
    const absent = [...helpers].filter((helper) => !existsSync(path.join(deployment.home, '.claude', helper)));
    expect(absent).toEqual([]);
  });

  it('deploys the collections that the set adds', () => {
    expect(readdirSync(path.join(deployment.home, '.claude', 'skills'))).toContain('create-jira-ticket');
  });

  it('deploys the global guidance and the declared collections', () => {
    expect(existsSync(path.join(deployment.home, '.claude', 'CLAUDE.md'))).toBe(true);
    expect(readdirSync(path.join(deployment.home, '.claude', 'skills'))).toContain('create-commit');
  });

  it('declares each collection once, with the base collections first', () => {
    const declaration = parse(readFileSync(path.join(deployment.home, '.agents', 'codeassembly.yaml'), 'utf8'));

    expect(declaration).toMatchObject({ collections: { use: ['recommended', 'triage', 'atlassian'] } });
  });

  it('restores the home that a trial wrote to', () => {
    const before = listTree(deployment.home);
    writeFileSync(path.join(deployment.home, '.claude', 'CLAUDE.md'), 'overwritten');
    writeFileSync(path.join(deployment.home, 'artifact.md'), 'new');

    restoreHome(deployment);

    expect(listTree(deployment.home)).toEqual(before);
  });
});

// region | Helpers

/** Returns each file under `dir` with its content, keyed by its relative path. */
function listTree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(entry.parentPath, entry.name);
    files[path.relative(dir, fullPath)] = readFileSync(fullPath, 'utf8');
  }
  return files;
}

// endregion | Helpers

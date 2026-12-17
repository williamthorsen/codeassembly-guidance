import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../src/test-utils/make-scratch-dir.ts';

const SCRIPT_PATH = path.resolve(import.meta.dirname, '..', 'sync-pinned-versions.ts');

describe('sync-pinned-versions script', () => {
  let packageDir: string;
  let skillPath: string;

  beforeEach(async () => {
    packageDir = makeScratchDir('sync-pinned-versions-script-');
    skillPath = path.join(packageDir, 'content', 'skills', 'x', 'SKILL.md');
    await mkdir(path.dirname(skillPath), { recursive: true });
    await writeFile(skillPath, 'pnpm dlx agent-logic@0.29.0 rules\n', 'utf8');
  });

  it('fails the check on a stale pin, rewrites it, then passes the check', async () => {
    await writePackageJson(packageDir, { devDependencies: { 'agent-logic': '0.30.0' } });

    const staleCheck = runScript(packageDir, ['--check']);
    expect(staleCheck.status).toBe(1);
    expect(staleCheck.stderr).toContain(`${skillPath} is stale`);
    expect(await readFile(skillPath, 'utf8')).toBe('pnpm dlx agent-logic@0.29.0 rules\n');

    expect(runScript(packageDir, []).status).toBe(0);
    expect(await readFile(skillPath, 'utf8')).toBe('pnpm dlx agent-logic@0.30.0 rules\n');

    expect(runScript(packageDir, ['--check']).status).toBe(0);
  });

  it('refuses a pinned package that package.json declares without an exact version', async () => {
    await writePackageJson(packageDir, { devDependencies: { 'agent-logic': 'catalog:' } });

    const result = runScript(packageDir, []);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${skillPath} pins agent-logic, which package.json declares as "catalog:"`);
  });
});

// region | Helpers

/** Runs the script on the package at `packageDir`. */
function runScript(packageDir: string, args: ReadonlyArray<string>): { status: number | null; stderr: string } {
  const result = spawnSync(process.execPath, [SCRIPT_PATH, '--package-dir', packageDir, ...args], { encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

/** Writes `manifest` as the `package.json` of the package at `packageDir`. */
async function writePackageJson(packageDir: string, manifest: object): Promise<void> {
  await writeFile(path.join(packageDir, 'package.json'), JSON.stringify(manifest), 'utf8');
}

// endregion | Helpers

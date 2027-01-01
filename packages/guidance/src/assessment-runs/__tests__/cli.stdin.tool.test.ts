import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';

const BUNDLE_PATH = path.join(import.meta.dirname, '..', '..', '..', 'content', 'scripts', 'assessment-runs.mjs');

/** A policy with a probe command, so that `rank` does not open the run store. */
const POLICY = {
  kind: 'code-health-fixture',
  skill: 'assess-code-health',
  inventory: 'repository',
  probe: { command: [process.execPath, '--version'] },
  signals: { age: { threshold: 180 } },
};

describe('assessment-runs rank, reading the clone list from stdin', () => {
  it('reads the whole list from a pipe whose writer is slower than the read', async () => {
    const { home, clone } = makeFixture();

    const result = await runRank(home, async (stdin) => {
      // eslint-disable-next-line sky-pilot/no-real-time-sleep -- fake timers cannot delay a write to another process.
      await delay(200);
      stdin.end(`${clone}\n`);
    });

    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(readSkippedPaths(result.stdout)).toEqual([clone]);
  });

  it('reads a list redirected from a file', async () => {
    const { home, clone } = makeFixture();
    const listFile = path.join(home, 'clones.txt');
    writeFileSync(listFile, `${clone}\n`);
    const fd = openSync(listFile, 'r');

    try {
      const result = await runRank(home, fd);

      expect(result.exitCode).toBe(0);
      expect(readSkippedPaths(result.stdout)).toEqual([clone]);
    } finally {
      closeSync(fd);
    }
  });

  it('ranks nothing from an empty stdin', async () => {
    const { home } = makeFixture();

    const result = await runRank(home, (stdin) => {
      stdin.end();
    });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, entries: [], apart: [], warnings: [] });
  });
});

// region | Helpers

/** Creates a home with a harness that declares the fixture policy, and a clone path that is not a git repository. */
function makeFixture(): { home: string; clone: string } {
  const home = makeScratchDir('assessment-runs-stdin-');
  const skillDir = path.join(home, 'harness', 'skills', 'assess-code-health');
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(path.join(skillDir, 'assessment-policy.json'), JSON.stringify(POLICY));
  const clone = path.join(home, 'not-a-repo');
  mkdirSync(clone);
  return { home, clone };
}

/** Returns the clone paths that the result's warnings report as skipped for lacking a GitHub remote. */
function readSkippedPaths(stdout: string): string[] {
  const result: unknown = JSON.parse(stdout);
  expect(result).toMatchObject({ ok: true });
  if (!isWarningList(result)) throw new Error(`rank did not return a warnings list: ${stdout}`);
  const skipped: string[] = [];
  for (const { message } of result.warnings) {
    const match = /^(.+) does not have a GitHub origin remote; skipped$/.exec(message);
    if (match?.[1] !== undefined) skipped.push(match[1]);
  }
  return skipped;
}

/** Narrows a parsed result to one whose `warnings` is a list of messages. */
function isWarningList(value: unknown): value is { warnings: Array<{ message: string }> } {
  if (typeof value !== 'object' || value === null || !('warnings' in value)) return false;
  const { warnings } = value;
  return (
    Array.isArray(warnings) &&
    warnings.every(
      (warning: unknown) =>
        typeof warning === 'object' && warning !== null && 'message' in warning && typeof warning.message === 'string',
    )
  );
}

/**
 * Runs the bundle's `rank --json` with `home` as its cwd and HOME, with stdin either a pipe that the `stdin` callback
 * writes or an open file descriptor.
 */
async function runRank(
  home: string,
  stdin: number | ((pipe: NodeJS.WritableStream) => Promise<void> | void),
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const child = spawn(process.execPath, [BUNDLE_PATH, 'rank', '--json', '--harness-dir', path.join(home, 'harness')], {
    cwd: home,
    env: { ...process.env, HOME: home },
    stdio: [typeof stdin === 'number' ? stdin : 'pipe', 'pipe', 'pipe'],
  });
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  child.stdout?.on('data', (chunk: Buffer) => {
    stdoutChunks.push(chunk);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    stderrChunks.push(chunk);
  });
  const exited = new Promise<number>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? -1));
  });
  if (typeof stdin !== 'number' && child.stdin !== null) await stdin(child.stdin);
  const exitCode = await exited;
  return {
    stdout: Buffer.concat(stdoutChunks).toString('utf8'),
    stderr: Buffer.concat(stderrChunks).toString('utf8'),
    exitCode,
  };
}

// endregion | Helpers

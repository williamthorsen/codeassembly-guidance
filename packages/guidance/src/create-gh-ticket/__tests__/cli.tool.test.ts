import { execFile } from 'node:child_process';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { beforeEach, describe, expect, it } from 'vitest';

import { isEnoent, isRecord } from '../../lib/type-guards.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';

const execFileAsync = promisify(execFile);

const CLI_PATH = fileURLToPath(new URL('../cli.ts', import.meta.url));

// A `gh` stand-in: It appends its argv to the log as one JSON line, answers the check's lookup with a public target,
// and prints an issue URL for `issue create`.
const GH_STUB = String.raw`#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify(args) + '\n');
if (args[0] === 'api') {
  process.stdout.write(JSON.stringify({ data: { repository: { visibility: 'PUBLIC' }, viewer: { login: 'me' } } }));
}
if (args[1] === 'create') process.stdout.write('https://github.com/acme/site/issues/12\n');
`;

describe('create-gh-ticket CLI', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = makeScratchDir('create-gh-ticket-');
    const ghPath = path.join(workDir, 'gh');
    await writeFile(ghPath, GH_STUB);
    await chmod(ghPath, 0o755);
  });

  it('passes a title containing shell syntax to gh byte-for-byte and prints only the result on stdout', async () => {
    const title = 'Quote `rm -rf` and $(whoami) safely';
    const bodyFile = path.join(workDir, 'body.md');
    await writeFile(bodyFile, 'Body with `code`.\n');

    const result = await runCli(workDir, ['create', '--title', title, '--body-file', bodyFile, '--repo', 'acme/site']);

    expect(result).toMatchObject({ exitCode: 0, stderr: '' });
    expect(JSON.parse(result.stdout)).toMatchObject({ number: 12, url: 'https://github.com/acme/site/issues/12' });
    expect((await readCalls(workDir)).at(-1)).toEqual(
      ['issue', 'create', '--title', title, '--body-file', bodyFile].concat(['--repo', 'acme/site']),
    );
  });

  it('exits 2 with the usage on stderr, and without calling gh, on a usage error', async () => {
    const result = await runCli(workDir, ['create', '--title', 'x']);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('create-gh-ticket: --body-file is required');
    expect(await readCalls(workDir)).toEqual([]);
  });
});

// region | Helpers

interface CliResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

/** Narrows a rejected `execFile` to the shape that reports a non-zero exit. */
function isExecError(error: unknown): error is { code: number; stderr: string; stdout: string } {
  return (
    isRecord(error) &&
    typeof error['code'] === 'number' &&
    typeof error['stderr'] === 'string' &&
    typeof error['stdout'] === 'string'
  );
}

/** Returns the argument list of each call that the `gh` stand-in received, in order. */
async function readCalls(workDir: string): Promise<unknown[]> {
  try {
    const log = await readFile(path.join(workDir, 'calls.log'), 'utf8');
    return log
      .trim()
      .split('\n')
      .map((line): unknown => JSON.parse(line));
  } catch (error) {
    if (isEnoent(error)) return [];
    throw error;
  }
}

/** Runs the CLI with the `gh` stand-in first on `PATH`, and returns its exit code and output. */
async function runCli(workDir: string, argv: readonly string[]): Promise<CliResult> {
  const env = {
    ...process.env,
    PATH: `${workDir}${path.delimiter}${process.env['PATH'] ?? ''}`,
    STUB_LOG: path.join(workDir, 'calls.log'),
  };
  try {
    const { stderr, stdout } = await execFileAsync(process.execPath, [CLI_PATH, ...argv], { env });
    return { exitCode: 0, stderr, stdout };
  } catch (error) {
    if (isExecError(error)) {
      return { exitCode: error.code, stderr: error.stderr, stdout: error.stdout };
    }
    throw error;
  }
}

// endregion | Helpers

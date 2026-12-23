import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

const BUNDLE_PATH = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'skills',
  'assess-security',
  'assess-security.mjs',
);

describe('assess-security bundle', () => {
  // The bundle runs rather than `cli.ts`, which uses syntax that Node's type stripping does not support.
  it
    .skipIf(!existsSync(BUNDLE_PATH))
    .each([[['--help']], [['-h']], [['journal', '--help']], [['journal', '-h']], [['check-deliverable', '--help']]])(
    'prints help to stdout and exits 0 for %j',
    async (argv) => {
      const { stdout, stderr } = await execFileAsync(process.execPath, [BUNDLE_PATH, ...argv]);

      expect(stderr).toBe('');
      expect(stdout).toMatch(/^assess-security\.mjs/);
    },
  );
});

import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';

describe('runCli', () => {
  it.each([
    ['an unknown command', ['nope']],
    ['a missing command', []],
    ['an unknown flag', ['clock', '--run-dir', 'r', '--stage', '1', '--event', 'start', '--nope']],
    ['a positional argument', ['clock', 'extra', '--run-dir', 'r', '--stage', '1', '--event', 'start']],
    ['a repeated single-value flag', ['clock', '--run-dir', 'r', '--run-dir', 's', '--stage', '1', '--event', 'end']],
    ['clock without --run-dir', ['clock', '--stage', '1', '--event', 'start']],
    ['clock with a stage outside 0 to 6', ['clock', '--run-dir', 'r', '--stage', '7', '--event', 'start']],
    ['clock with an unknown event', ['clock', '--run-dir', 'r', '--stage', '1', '--event', 'pause']],
    ['export into the run directory', ['export', '--run-dir', 'r', '--commit', 'HEAD', '--out', 'r', '--scope', 'a']],
    [
      'export inside the run directory',
      ['export', '--run-dir', 'r', '--commit', 'HEAD', '--out', 'r/t', '--scope', 'a'],
    ],
  ])('reports invalid-args for %s', (_label, argv) => {
    expect(runCli(argv, buildContext('/nowhere'))).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('refuses a second export into a run directory, and leaves the first in place', () => {
    const runDir = path.join(makeScratchDir('security-cli-'), 'run');
    updateRunRecord(runDir, (record) => ({
      ...record,
      export: { commit: 'f'.repeat(40), root: '/repo', scope: ['app'], exclude: [], out: '/tree', files: [] },
    }));

    const result = runCli(
      ['export', '--run-dir', runDir, '--commit', 'HEAD', '--out', '/elsewhere', '--scope', 'app'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(readRunRecord(runDir).export?.out).toBe('/tree');
  });
});

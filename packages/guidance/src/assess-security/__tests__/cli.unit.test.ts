import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildLensReport } from '../test-utils/build-lens-report.ts';

/** Every flag that `export` requires, except `--out`. */
const EXPORT_FLAGS = ['--run-dir', 'r', '--commit', 'HEAD', '--scope', 'a', '--purpose', 'review'];

describe('runCli', () => {
  it.each([
    ['an unknown command', ['nope']],
    ['a missing command', []],
    ['an inherited property as a command', ['toString']],
    ['an unknown flag', ['clock', '--run-dir', 'r', '--stage', '1', '--event', 'start', '--nope']],
    ['a flag that the command does not take', ['coverage', '--run-dir', 'r', '--scope', 'a']],
    ['an unknown command with a flag that no command takes', ['nope', '--nope']],
    ['a positional argument', ['clock', 'extra', '--run-dir', 'r', '--stage', '1', '--event', 'start']],
    ['a repeated single-value flag', ['clock', '--run-dir', 'r', '--run-dir', 's', '--stage', '1', '--event', 'end']],
    ['clock without --run-dir', ['clock', '--stage', '1', '--event', 'start']],
    ['clock with a stage outside 0 to 6', ['clock', '--run-dir', 'r', '--stage', '7', '--event', 'start']],
    ['clock with an unknown event', ['clock', '--run-dir', 'r', '--stage', '1', '--event', 'pause']],
    ['export into the run directory', ['export', ...EXPORT_FLAGS, '--out', 'r']],
    ['export inside the run directory', ['export', ...EXPORT_FLAGS, '--out', 'r/t']],
    ['export without --purpose', ['export', '--run-dir', 'r', '--commit', 'HEAD', '--out', 'o', '--scope', 'a']],
    ['export with an unknown purpose', ['export', ...EXPORT_FLAGS, '--out', 'o', '--purpose', 'audit']],
    ['schema without --kind', ['schema']],
    ['schema with an unknown kind', ['schema', '--kind', 'map']],
    ['validate without --file', ['validate', '--kind', 'refutation']],
    ['validate --kind deliverable-review without --batch', ['validate', '--kind', 'deliverable-review', '--file', 'f']],
    [
      'validate --batch with a kind that takes none',
      ['validate', '--kind', 'refutation', '--file', 'f', '--batch', 'b'],
    ],
  ])('reports invalid-args for %s', (_label, argv) => {
    expect(runCli(argv, buildContext('/nowhere'))).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('names the command and the flag that it does not take', () => {
    expect(runCli(['schema', '--kind', 'refutation', '--run-dir', 'r'], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
      message: 'schema does not take --run-dir',
    });
  });

  it('reports an unknown command before its flags', () => {
    expect(runCli(['nope', '--nope'], buildContext('/nowhere'))).toMatchObject({
      message: expect.stringMatching(/^expected a command/),
    });
  });

  it('refuses a second export into a run directory, and leaves the first in place', () => {
    const runDir = path.join(makeScratchDir('security-cli-'), 'run');
    updateRunRecord(runDir, (record) => ({
      ...record,
      export: { commit: 'f'.repeat(40), root: '/repo', scope: ['app'], exclude: [], out: '/tree', files: [] },
    }));

    const result = runCli(
      [
        'export',
        '--run-dir',
        runDir,
        '--commit',
        'HEAD',
        '--out',
        '/elsewhere',
        '--scope',
        'app',
        '--purpose',
        'review',
      ],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(readRunRecord(runDir).export?.out).toBe('/tree');
  });
});

describe('schema', () => {
  it.each(['dispositions', 'lens-report', 'recommendations', 'refutation', 'report-notes'])(
    'prints the JSON Schema of a %s',
    (kind) => {
      const result = runCli(['schema', '--kind', kind], buildContext('/nowhere'));

      expect(result).toMatchObject({ ok: true, kind, schema: { type: 'object', additionalProperties: false } });
    },
  );

  it('lists every section of a lens report as required', () => {
    const result = runCli(['schema', '--kind', 'lens-report'], buildContext('/nowhere'));

    expect(result).toMatchObject({ schema: { required: Object.keys(buildLensReport()) } });
  });
});

describe('validate', () => {
  it('accepts a valid file and reports invalid-input for an invalid one', () => {
    const scratch = makeScratchDir('security-validate-');
    writeFileSync(path.join(scratch, 'good.json'), JSON.stringify(buildLensReport()));
    writeFileSync(path.join(scratch, 'bad.json'), JSON.stringify({ ...buildLensReport(), batch: 1 }));

    expect(runCli(['validate', '--kind', 'lens-report', '--file', 'good.json'], buildContext(scratch))).toEqual({
      ok: true,
      kind: 'lens-report',
      file: path.join(scratch, 'good.json'),
    });
    expect(runCli(['validate', '--kind', 'lens-report', '--file', 'bad.json'], buildContext(scratch))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('checks a deliverable review against the deliverable text that --batch names', () => {
    const scratch = makeScratchDir('security-validate-');
    const point = { id: 'P01', kind: 'unclear-limit', section: 'Limits', concern: 'Who answers it?', suggestion: null };
    writeFileSync(path.join(scratch, 'text.md'), '## Limits\n\nThe mobile client was not reviewed.\n');
    writeFileSync(path.join(scratch, 'good.json'), JSON.stringify({ points: [{ ...point, quote: 'mobile client' }] }));
    writeFileSync(path.join(scratch, 'bad.json'), JSON.stringify({ points: [{ ...point, quote: 'web client' }] }));
    const argv = (file: string) => ['validate', '--kind', 'deliverable-review', '--file', file, '--batch', 'text.md'];

    expect(runCli(argv('good.json'), buildContext(scratch))).toEqual({
      ok: true,
      kind: 'deliverable-review',
      file: path.join(scratch, 'good.json'),
    });
    expect(runCli(argv('bad.json'), buildContext(scratch))).toMatchObject({ ok: false, error: 'invalid-input' });
  });
});

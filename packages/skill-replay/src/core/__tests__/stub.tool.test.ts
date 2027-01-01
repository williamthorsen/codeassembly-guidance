import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import { readCallLog, type StubRulesFile } from '../call-log.ts';
import { installStubs } from '../install-stubs.ts';
import { STUB_ENV } from '../stub.ts';

const RULES: StubRulesFile = {
  captureFlags: ['--body-file'],
  programs: {
    gh: [
      { args: ['issue', 'create'], stdout: 'first\n', stderr: '', exitCode: 0, once: true },
      { args: ['issue', 'create'], stdout: 'second\n', stderr: '', exitCode: 0, once: false },
      { args: ['issue', { regex: '^vi' }], stdout: '', stderr: 'not found\n', exitCode: 4, once: false },
    ],
  },
};

describe('stub', () => {
  it('answers from the first matching rule and records the argv and the captured file', () => {
    const trial = makeTrial();
    writeFileSync(path.join(trial.dir, 'body.md'), 'Ticket body');

    const result = trial.run('gh', ['issue', 'create', '--title', 'T', '--body-file', 'body.md']);

    expect(result).toMatchObject({ status: 0, stdout: 'first\n' });
    expect(readCallLog(trial.logPath)).toEqual([
      expect.objectContaining({
        type: 'call',
        program: 'gh',
        argv: ['issue', 'create', '--title', 'T', '--body-file', 'body.md'],
        files: { '--body-file': 'Ticket body' },
        rule: 0,
      }),
    ]);
  });

  it('uses a once rule up, so that a later call falls to the next rule', () => {
    const trial = makeTrial();

    const outputs = [1, 2, 3].map(() => trial.run('gh', ['issue', 'create']).stdout);

    expect(outputs).toEqual(['first\n', 'second\n', 'second\n']);
  });

  it('answers with the rule stderr and exit code, matching an argument by pattern', () => {
    const trial = makeTrial();

    expect(trial.run('gh', ['issue', 'view', '12'])).toMatchObject({ status: 4, stderr: 'not found\n' });
  });

  it('logs a call that no rule matches as unmatched and exits 1', () => {
    const trial = makeTrial();

    const result = trial.run('twg', ['jira', 'workitem', 'get', 'DEMO-1']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no stub rule matches: twg jira workitem get DEMO-1');
    expect(readCallLog(trial.logPath)).toEqual([expect.objectContaining({ type: 'unmatched', program: 'twg' })]);
  });
});

// region | Helpers

/** Creates a trial directory with `gh` and `twg` stubs and returns a runner for them. */
function makeTrial(): {
  dir: string;
  logPath: string;
  run: (program: string, args: string[]) => { status: number | null; stdout: string; stderr: string };
} {
  const { dir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-stub-' }));
  const binDir = path.join(dir, 'bin');
  const logPath = path.join(dir, 'calls.jsonl');
  const rulesPath = path.join(dir, 'rules.json');
  writeFileSync(rulesPath, JSON.stringify(RULES));
  installStubs(binDir, ['gh', 'twg'], process.execPath);
  const env = {
    PATH: process.env['PATH'] ?? '',
    [STUB_ENV.log]: logPath,
    [STUB_ENV.rules]: rulesPath,
    [STUB_ENV.state]: path.join(dir, 'state.json'),
  };
  return {
    dir,
    logPath,
    run: (program, args) => {
      const result = spawnSync(path.join(binDir, program), args, { cwd: dir, env, encoding: 'utf8' });
      return { status: result.status, stdout: result.stdout, stderr: result.stderr };
    },
  };
}

// endregion | Helpers

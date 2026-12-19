import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import { readCallLog } from '../call-log.ts';
import { DEFAULT_ALLOWLIST, installStubs, linkAllowlist, resolveBash } from '../install-stubs.ts';
import { writeTrialShell } from '../trial-shell.ts';

describe(writeTrialShell, () => {
  it('runs a command under the trial HOME with only allowlisted variables', () => {
    const trial = makeTrial();

    const result = trial.run('printf "%s\\n" "$HOME"; env | cut -d= -f1 | sort');

    const [home, ...names] = result.stdout.trim().split('\n');
    expect(result.status).toBe(0);
    expect(home).toBe(trial.home);
    // Bash sets `PWD`, `SHLVL`, `OLDPWD`, and `_` itself, and the script's own bash sets `TERM` when it is unset.
    expect(names.filter((name) => !['PWD', 'SHLVL', '_', 'OLDPWD'].includes(name))).toEqual(
      [
        'BASH_ENV',
        'GIT_ALLOW_PROTOCOL',
        'GIT_CONFIG_NOSYSTEM',
        'GIT_TERMINAL_PROMPT',
        'HOME',
        'LANG',
        'PATH',
        'SHELL',
        'SKILL_REPLAY_LOG',
        'SKILL_REPLAY_RULES',
        'SKILL_REPLAY_STATE',
        'TERM',
        'TMPDIR',
      ].toSorted(),
    );
  });

  it('resolves a stubbed program before the allowlist', () => {
    const trial = makeTrial();

    const result = trial.run('gh issue list');

    expect(result.status).toBe(1);
    expect(readCallLog(trial.logPath)).toEqual([expect.objectContaining({ type: 'unmatched', program: 'gh' })]);
  });

  it('keeps the stubs first on PATH when the command sources a file that exports another PATH', () => {
    const trial = makeTrial();
    writeFileSync(path.join(trial.home, 'snapshot.sh'), 'export PATH=/usr/bin:/bin:/opt/homebrew/bin\n');

    trial.run('source "$HOME/snapshot.sh" 2>/dev/null; gh issue list');

    expect(readCallLog(trial.logPath)).toEqual([expect.objectContaining({ type: 'unmatched', program: 'gh' })]);
  });

  it('records each command that it receives', () => {
    const trial = makeTrial();

    trial.run('true');
    trial.run('printf "a\\nb"');

    expect(readFileSync(trial.commandLogPath, 'utf8').split('\0')).toEqual(['true', 'printf "a\\nb"', '']);
  });

  it('logs a program that is neither stubbed nor allowlisted and exits 127', () => {
    const trial = makeTrial();

    const result = trial.run('vercel deploy --prod');

    expect(result.status).toBe(127);
    expect(result.stderr).toContain('vercel: not stubbed or allowlisted');
    expect(readCallLog(trial.logPath)).toEqual([
      expect.objectContaining({ type: 'missing', program: 'vercel', argv: ['deploy', '--prod'] }),
    ]);
  });

  it('logs a missing program called from a script that the command runs', () => {
    const trial = makeTrial();
    writeFileSync(path.join(trial.home, 'helper.sh'), '#!/bin/bash\nterraform plan\n', { mode: 0o755 });

    const result = trial.run('bash "$HOME/helper.sh"');

    expect(result.status).toBe(127);
    expect(readCallLog(trial.logPath)).toEqual([expect.objectContaining({ type: 'missing', program: 'terraform' })]);
  });
});

// region | Helpers

/** Creates a trial with a `gh` stub, the default allowlist, and a trial shell, and returns a runner for it. */
function makeTrial(): {
  home: string;
  logPath: string;
  commandLogPath: string;
  run: (command: string) => { status: number | null; stdout: string; stderr: string };
} {
  const { dir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-shell-' }));
  const home = path.join(dir, 'home');
  const tmpDir = path.join(dir, 'tmp');
  mkdirSync(home);
  mkdirSync(tmpDir);
  const stubDir = path.join(dir, 'stubs');
  const allowDir = path.join(dir, 'allow');
  const logPath = path.join(dir, 'calls.jsonl');
  const rulesPath = path.join(dir, 'rules.json');
  const commandLogPath = path.join(dir, 'commands.log');
  writeFileSync(rulesPath, JSON.stringify({ captureFlags: [], programs: {} }));
  installStubs(stubDir, ['gh'], process.execPath);
  linkAllowlist(allowDir, DEFAULT_ALLOWLIST, process.env['PATH'] ?? '', process.execPath);
  const shellPath = writeTrialShell({
    dir,
    home,
    stubDir,
    allowDir,
    tmpDir,
    logPath,
    rulesPath,
    statePath: path.join(dir, 'state.json'),
    commandLogPath,
    nodePath: process.execPath,
    bashPath: requireBash(),
  });
  return {
    home,
    logPath,
    commandLogPath,
    run: (command) => {
      // `LANG` passes through when set; `SECRET_TOKEN` stands for every variable that the shell clears.
      const env = { PATH: process.env['PATH'] ?? '', LANG: 'en_US.UTF-8', SECRET_TOKEN: 'leak' };
      const result = spawnSync(shellPath, [command], { cwd: home, env, encoding: 'utf8' });
      return { status: result.status, stdout: result.stdout, stderr: result.stderr };
    },
  };
}

/** Returns a bash that supports `command_not_found_handle`, failing the test when the machine lacks one. */
function requireBash(): string {
  const bashPath = resolveBash(process.env['PATH'] ?? '');
  if (bashPath === undefined) throw new Error('These tests need bash 4 or later on PATH');
  return bashPath;
}

// endregion | Helpers

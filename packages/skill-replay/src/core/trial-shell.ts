import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { STUB_SCRIPT } from './install-stubs.ts';
import { quoteShell } from './shell-quote.ts';
import { STUB_ENV } from './stub.ts';

/** Variables that pass from the caller into a trial when set; the trial shell clears every other one. */
export const PASSTHROUGH_ENV = ['LANG', 'LC_ALL', 'TERM'] as const;

/** The paths that a trial shell binds its commands to. */
export interface TrialShellOptions {
  /** Directory that receives the shell and its `BASH_ENV` file. */
  dir: string;
  home: string;
  stubDir: string;
  allowDir: string;
  tmpDir: string;
  logPath: string;
  rulesPath: string;
  statePath: string;
  /** File to which the shell appends each command that it receives, each terminated by a NUL. */
  commandLogPath: string;
  nodePath: string;
  bashPath: string;
}

/**
 * Writes the trial shell, which runs its one argument with `bash -c` under the trial's `HOME`, a `PATH` of the stubs
 * then the allowlist, and an environment cleared to an allowlist. Its `BASH_ENV` file logs a call to any program
 * found on neither and returns 127. Returns the shell's path.
 */
export function writeTrialShell(options: TrialShellOptions): string {
  const bashEnvPath = path.join(options.dir, 'bash-env.sh');
  const shellPath = path.join(options.dir, 'trial-shell.sh');

  writeFileSync(
    bashEnvPath,
    [
      '# Loaded by every non-interactive bash in a skill-replay trial.',
      'command_not_found_handle() {',
      `  ${quoteShell(options.nodePath)} ${quoteShell(STUB_SCRIPT)} missing "$@"`,
      '  return 127',
      '}',
      // A harness may source a snapshot of the user's shell, which exports the user's `PATH`, before each command.
      'readonly PATH',
      '',
    ].join('\n'),
  );

  const assignments: Array<[string, string]> = [
    ['HOME', options.home],
    ['PATH', `${options.stubDir}${path.delimiter}${options.allowDir}`],
    ['SHELL', path.join(options.allowDir, 'bash')],
    ['BASH_ENV', bashEnvPath],
    ['TMPDIR', options.tmpDir],
    [STUB_ENV.log, options.logPath],
    [STUB_ENV.rules, options.rulesPath],
    [STUB_ENV.state, options.statePath],
    // Refuse every remote transport, so that a fetch of the scenario's fictional origin fails at once.
    ['GIT_ALLOW_PROTOCOL', 'file'],
    ['GIT_CONFIG_NOSYSTEM', '1'],
    ['GIT_TERMINAL_PROMPT', '0'],
  ];
  const lines = [
    `#!${options.bashPath}`,
    '# Runs one command, its only argument, in a skill-replay trial environment.',
    // Record the command, NUL-terminated because a command may span lines.
    String.raw`printf '%s\0' "$1" >> ${quoteShell(options.commandLogPath)}`,
    'exec /usr/bin/env -i \\',
    ...assignments.map(([name, value]) => `  ${name}=${quoteShell(value)} \\`),
    ...PASSTHROUGH_ENV.map((name) => `  \${${name}+"${name}=$${name}"} \\`),
    // Bash skips `BASH_ENV` when its stdin is a socket, as a Node-spawned process's is.
    `  ${quoteShell(options.bashPath)} -c "$1" </dev/null`,
    '',
  ];
  writeFileSync(shellPath, lines.join('\n'), { mode: 0o755 });
  return shellPath;
}

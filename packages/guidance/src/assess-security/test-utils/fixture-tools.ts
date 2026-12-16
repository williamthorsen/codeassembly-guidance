import { writeFileSync } from 'node:fs';

import type { ScanDependencies } from '../scanners/scanner.ts';
import type { Invocation, ToolOutcome } from '../tools.ts';
import { readFixture, readSemgrepWithLines } from './scanner-fixtures.ts';

/**
 * Builds tool dependencies whose `PATH` contains `commands`, under `/bin`, and that answer each scanner invocation from
 * the captured fixtures, writing gitleaks reports and downloaded databases where the invocation asks. Every
 * invocation is pushed to `calls`.
 */
export function buildFixtureTools(commands: readonly string[], calls: Invocation[]): ScanDependencies {
  return {
    git: () => {
      throw new Error('git must not run');
    },
    which: (command) => (commands.includes(command) ? `/bin/${command}` : undefined),
    runTool(invocation): ToolOutcome {
      calls.push(invocation);
      return answerInvocation(invocation);
    },
  };
}

// region | Helpers

/** Answers one invocation with the fixture output of the scanner that it names. */
function answerInvocation(invocation: Invocation): ToolOutcome {
  const words = [invocation.command, ...invocation.args].join(' ');
  if (words.includes('curl')) {
    writeFileSync(invocation.args[invocation.args.indexOf('--output') + 1] ?? '', '');
    return buildSuccess('');
  }
  if (words.includes('--version') || /\bversion$/.test(words)) {
    if (words.includes('osv')) return buildSuccess('osv-scanner version: 2.7.1\nosv-scalibr version: 0.5.3\n');
    if (words.includes('hadolint')) return buildSuccess('Haskell Dockerfile Linter 2.16.1\n');
    if (words.includes('semgrep')) return buildSuccess('1.189.0\n');
    return buildSuccess('v8.30.1\n');
  }
  if (words.includes('gitleaks') || invocation.args.includes('--redact')) {
    const reportPath = invocation.args[invocation.args.indexOf('--report-path') + 1] ?? '';
    const isTree = invocation.args.includes('dir');
    writeFileSync(reportPath, JSON.stringify(readFixture(`gitleaks-8.30.1-${isTree ? 'dir' : 'git'}.json`)));
    return buildSuccess('');
  }
  if (words.includes('osv') || invocation.args.includes('--offline')) {
    return { exitCode: 1, stdout: JSON.stringify(readFixture('osv-scanner-2.7.1.json')), stderr: '' };
  }
  if (invocation.args.includes('--no-fail')) return buildSuccess(JSON.stringify(readFixture('hadolint-2.16.1.json')));
  if (invocation.args.includes('--metrics')) return buildSuccess(JSON.stringify(readSemgrepWithLines()));
  return { spawnError: `unexpected invocation: ${words}` };
}

/** Builds the outcome of a tool that exits 0 and prints `stdout`. */
function buildSuccess(stdout: string): ToolOutcome {
  return { exitCode: 0, stdout, stderr: '' };
}

// endregion | Helpers

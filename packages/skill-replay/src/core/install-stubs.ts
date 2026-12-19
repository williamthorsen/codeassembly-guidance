import { execFileSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { StubRulesFile } from './call-log.ts';
import type { Scenario } from './scenario.ts';
import { quoteShell } from './shell-quote.ts';

/** The stub program that each shim runs. */
export const STUB_SCRIPT = path.join(import.meta.dirname, 'stub-bin.ts');

/**
 * Real programs that a trial's commands may run. A program that a skill legitimately needs is added here or to its
 * set's `allow` list, never stubbed.
 */
export const DEFAULT_ALLOWLIST = [
  'awk',
  'basename',
  'bash',
  'cat',
  'chmod',
  'cmp',
  'cp',
  'cut',
  'date',
  'diff',
  'dirname',
  'env',
  'expr',
  'fd',
  'find',
  'git',
  'grep',
  'head',
  'jq',
  'ln',
  'ls',
  'mkdir',
  'mktemp',
  'mv',
  'node',
  'od',
  'openssl',
  'printf',
  'python3',
  'readlink',
  'realpath',
  'rg',
  'rm',
  'rmdir',
  'sed',
  'sh',
  'shasum',
  'sleep',
  'sort',
  'stat',
  'tail',
  'tee',
  'test',
  'touch',
  'tr',
  'uname',
  'uniq',
  'wc',
  'which',
  'xargs',
] as const;

/** The result of linking the allowlist: what was linked, and what this machine lacks or offers only as a shim. */
export interface AllowlistResult {
  linked: string[];
  skipped: string[];
}

/** Writes one shim per program into `binDir`, each running the stub under `nodePath`. */
export function installStubs(binDir: string, programs: Iterable<string>, nodePath: string): void {
  mkdirSync(binDir, { recursive: true });
  for (const program of programs) {
    const shim = `#!/bin/sh\nexec ${quoteShell(nodePath)} ${quoteShell(STUB_SCRIPT)} call ${quoteShell(program)} "$@"\n`;
    writeFileSync(path.join(binDir, program), shim, { mode: 0o755 });
  }
}

/**
 * Links each named program into `dir`, resolved from `searchPath`. `node` links to `nodePath` and `python3` to the
 * interpreter that it reports, because a version manager's shim fails under a scratch `HOME`; any other program found
 * only in a `shims` directory is skipped for the same reason. `bash` links to the one that `resolveBash` returns.
 */
export function linkAllowlist(
  dir: string,
  names: Iterable<string>,
  searchPath: string,
  nodePath: string,
): AllowlistResult {
  mkdirSync(dir, { recursive: true });
  const result: AllowlistResult = { linked: [], skipped: [] };
  const uniqueNames = new Set(names);
  for (const name of uniqueNames) {
    const target = resolveReal(name, searchPath, nodePath);
    if (target === undefined) {
      result.skipped.push(name);
      continue;
    }
    symlinkSync(target, path.join(dir, name));
    result.linked.push(name);
  }
  return result;
}

/**
 * Returns the first bash on `searchPath` whose major version is at least 4, which the trial shell's
 * `command_not_found_handle` needs; macOS's `/bin/bash` is 3.2.
 */
export function resolveBash(searchPath: string): string | undefined {
  for (const dir of searchPath.split(path.delimiter)) {
    if (dir === '' || dir.split(path.sep).includes('shims')) continue;
    const candidate = path.join(dir, 'bash');
    try {
      accessSync(candidate, constants.X_OK);
      const major = execFileSync(candidate, ['-c', 'echo "${BASH_VERSINFO[0]}"'], { encoding: 'utf8' }).trim();
      if (Number(major) >= 4) return candidate;
    } catch {
      // Try the next directory.
    }
  }
  return undefined;
}

/** Writes the rules file that a trial's stubs read. */
export function writeStubRules(rulesPath: string, scenario: Scenario): void {
  const rules: StubRulesFile = { captureFlags: scenario.captureFlags, programs: scenario.stubs };
  writeFileSync(rulesPath, JSON.stringify(rules, undefined, 2));
}

// region | Helpers

/** Returns the first executable named `name` on `searchPath`, or undefined. */
function findOnPath(name: string, searchPath: string): string | undefined {
  for (const dir of searchPath.split(path.delimiter)) {
    if (dir === '') continue;
    const candidate = path.join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Try the next directory.
    }
  }
  return undefined;
}

/**
 * Returns the real executable for `name`, or undefined when the machine lacks one outside a version manager's shims.
 */
function resolveReal(name: string, searchPath: string, nodePath: string): string | undefined {
  if (name === 'node') return nodePath;
  if (name === 'bash') return resolveBash(searchPath);
  const found = findOnPath(name, searchPath);
  if (found === undefined) return undefined;
  if (name === 'python3') {
    try {
      return execFileSync(found, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
    } catch {
      return undefined;
    }
  }
  return found.split(path.sep).includes('shims') ? undefined : found;
}

// endregion | Helpers

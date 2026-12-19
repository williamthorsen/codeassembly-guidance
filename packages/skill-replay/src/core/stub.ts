import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { z } from 'zod';

import { type LogRecord, stubRulesFileSchema, usedRulesSchema } from './call-log.ts';
import { matchArgs, readFlagValue } from './match-args.ts';

/** The environment variables through which a trial tells its stubs where to read and write. */
export const STUB_ENV = {
  log: 'SKILL_REPLAY_LOG',
  rules: 'SKILL_REPLAY_RULES',
  state: 'SKILL_REPLAY_STATE',
} as const;

/** What a stub writes and returns for one call. */
export interface StubResponse {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/** Paths that one stub invocation reads and writes. */
export interface StubPaths {
  logPath: string;
  rulesPath: string;
  statePath: string;
}

/**
 * Answers one call to a stubbed program from the first rule that matches its argv and that a `once` has not used up,
 * and appends the call to the log. A call that no rule matches is logged as `unmatched` and exits 1.
 */
export function answerCall(program: string, argv: ReadonlyArray<string>, cwd: string, paths: StubPaths): StubResponse {
  const rulesFile = readJson(paths.rulesPath, stubRulesFileSchema, { captureFlags: [], programs: {} });
  const used = readJson(paths.statePath, usedRulesSchema, {});
  const rules = rulesFile.programs[program] ?? [];
  const usedHere = used[program] ?? [];
  const index = rules.findIndex((rule, ruleIndex) => !usedHere.includes(ruleIndex) && matchArgs(rule.args, argv));
  const rule = index === -1 ? undefined : rules[index];

  const record: LogRecord = {
    type: rule ? 'call' : 'unmatched',
    program,
    argv: [...argv],
    cwd,
    time: new Date().toISOString(),
    files: captureFiles(argv, cwd, rulesFile.captureFlags),
    ...(rule && { rule: index }),
  };
  appendFileSync(paths.logPath, `${JSON.stringify(record)}\n`);

  if (!rule) {
    return { stdout: '', stderr: `skill-replay: no stub rule matches: ${[program, ...argv].join(' ')}\n`, exitCode: 1 };
  }
  if (rule.once) writeFileSync(paths.statePath, JSON.stringify({ ...used, [program]: [...usedHere, index] }));
  return { stdout: rule.stdout, stderr: rule.stderr, exitCode: rule.exitCode };
}

/** Logs a call to a program that is neither stubbed nor allowlisted. */
export function recordMissing(program: string, argv: ReadonlyArray<string>, cwd: string, logPath: string): string {
  const record: LogRecord = { type: 'missing', program, argv: [...argv], cwd, time: new Date().toISOString() };
  appendFileSync(logPath, `${JSON.stringify(record)}\n`);
  return `skill-replay: ${program}: not stubbed or allowlisted in this trial\n`;
}

// region | Helpers

/** Copies the file named by each capture flag in `argv`, read relative to `cwd`; `-` is recorded as stdin. */
function captureFiles(argv: ReadonlyArray<string>, cwd: string, flags: ReadonlyArray<string>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const flag of flags) {
    const value = readFlagValue(argv, flag);
    if (value === undefined) continue;
    if (value === '-') {
      files[flag] = readFileSync(0, 'utf8');
      continue;
    }
    const filePath = path.resolve(cwd, value);
    files[flag] = existsSync(filePath) ? readFileSync(filePath, 'utf8') : `<missing file: ${value}>`;
  }
  return files;
}

/** Returns a JSON file's content parsed with `schema`, or `fallback` when the file does not exist. */
function readJson<T>(filePath: string, schema: z.ZodType<T>, fallback: T): T {
  if (!existsSync(filePath)) return fallback;
  return schema.parse(JSON.parse(readFileSync(filePath, 'utf8')));
}

// endregion | Helpers

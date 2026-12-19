import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

const callRecordSchema = z.object({
  type: z.enum(['call', 'unmatched']),
  program: z.string(),
  argv: z.array(z.string()),
  cwd: z.string(),
  time: z.string(),
  /** Content of each captured flag's file, keyed by flag. */
  files: z.record(z.string(), z.string()),
  rule: z.int().optional(),
});

const missingRecordSchema = z.object({
  type: z.literal('missing'),
  program: z.string(),
  argv: z.array(z.string()),
  cwd: z.string(),
  time: z.string(),
});

const logRecordSchema = z.discriminatedUnion('type', [callRecordSchema, missingRecordSchema]);

export type CallRecord = z.infer<typeof callRecordSchema>;
export type LogRecord = z.infer<typeof logRecordSchema>;
export type MissingRecord = z.infer<typeof missingRecordSchema>;

/** The rules file that a trial's stubs read. */
export const stubRulesFileSchema = z.object({
  captureFlags: z.array(z.string()),
  programs: z.record(
    z.string(),
    z.array(
      z.object({
        args: z.array(z.union([z.string(), z.object({ regex: z.string() })])),
        stdout: z.string(),
        stderr: z.string(),
        exitCode: z.int(),
        once: z.boolean(),
      }),
    ),
  ),
});

/** The indices of the `once` rules that a trial has used, per program. */
export const usedRulesSchema = z.record(z.string(), z.array(z.int()));

export type StubRulesFile = z.infer<typeof stubRulesFileSchema>;

/** Reads a trial's call log, one JSON record per line; a log that was never written is empty. */
export function readCallLog(logPath: string): LogRecord[] {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => logRecordSchema.parse(JSON.parse(line)));
}

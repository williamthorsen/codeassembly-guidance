import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { CommandError } from './command-error.ts';
import { BRIEF_VERSION, type ExportRecord, type RunRecord, RunRecordSchema, type StageNumber } from './schemas.ts';

/** The run record's file name inside the run directory. */
export const RUN_RECORD_FILE = 'run.json';

/** Returns the run record in `runDir`, or a new one when the directory does not contain one. */
export function readRunRecord(runDir: string): RunRecord {
  const file = path.join(runDir, RUN_RECORD_FILE);
  if (!existsSync(file)) return { briefVersion: BRIEF_VERSION, stages: {} };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CommandError('invalid-run-record', `${file} is not JSON: ${describeError(error)}`);
  }
  const parsed = RunRecordSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`);
    throw new CommandError('invalid-run-record', `${file}: ${issues.join('; ')}`);
  }
  return parsed.data;
}

/** Returns the run record's export, throwing `missing-export` when the record does not have one. */
export function requireExport(record: RunRecord): ExportRecord {
  if (record.export === undefined) {
    throw new CommandError('missing-export', 'the run record has no export; run `export` first');
  }
  return record.export;
}

/**
 * Stamps a stage's start or end. A second start, an end without a start, and a second end are refused, so that a rerun
 * never overwrites a measured time.
 */
export function stampStage(record: RunRecord, stage: StageNumber, event: 'end' | 'start', now: Date): RunRecord {
  const times = record.stages[stage] ?? {};
  if (times[event] !== undefined) {
    throw new CommandError('invalid-args', `stage ${stage} already has a ${event} time`);
  }
  if (event === 'end' && times.start === undefined) {
    throw new CommandError('invalid-args', `stage ${stage} has no start time`);
  }
  return { ...record, stages: { ...record.stages, [stage]: { ...times, [event]: now.toISOString() } } };
}

/** Applies `change` to the run record in `runDir` and writes the result, creating the directory when absent. */
export function updateRunRecord(runDir: string, change: (record: RunRecord) => RunRecord): RunRecord {
  const updated = change(readRunRecord(runDir));
  mkdirSync(runDir, { recursive: true });
  const file = path.join(runDir, RUN_RECORD_FILE);
  // Write through a temporary file so that an interrupted write never leaves a truncated record.
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  renameSync(temporary, file);
  return updated;
}

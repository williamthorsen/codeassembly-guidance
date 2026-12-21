import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isRecord } from '../lib/type-guards.ts';
import { CommandError } from './command-error.ts';
import { type RunRecord, RunRecordSchema } from './run-record-schemas.ts';
import { BRIEF_VERSION, type ExportRecord, type StageNumber } from './schemas.ts';

/** The run record's file name inside the run directory. */
export const RUN_RECORD_FILE = 'run.json';

/**
 * Returns the run record in `runDir`, in the current shape even when an earlier helper wrote it, or a new one when the
 * directory does not contain one.
 */
export function readRunRecord(runDir: string): RunRecord {
  const file = path.join(runDir, RUN_RECORD_FILE);
  if (!existsSync(file)) return { briefVersion: BRIEF_VERSION, stages: {} };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CommandError('invalid-run-record', `${file} is not JSON: ${describeError(error)}`);
  }
  const parsed = RunRecordSchema.safeParse(upgradeRunRecord(json));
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

// region | Helpers

/** Returns `value` with each field that `names` keys moved into a new `counts` object under its mapped name. */
function moveCounts(value: unknown, names: Readonly<Record<string, string>>): unknown {
  if (!isRecord(value) || 'counts' in value) return value;
  const bare = Object.keys(names).filter((name) => Object.hasOwn(value, name));
  if (bare.length === 0) return value;
  const rest = Object.fromEntries(Object.entries(value).filter(([key]) => !bare.includes(key)));
  const counts = bare.map((name): [string, unknown] => [names[name] ?? name, value[name]]);
  return { ...rest, counts: Object.fromEntries(counts) };
}

/** Returns `section` with `moveCounts` applied to each entry of its `key` array. */
function upgradeEntries(section: unknown, key: string, names: Readonly<Record<string, string>>): unknown {
  if (!isRecord(section)) return section;
  const entries: unknown = section[key];
  if (!Array.isArray(entries)) return section;
  const items: readonly unknown[] = entries;
  return { ...section, [key]: items.map((entry) => moveCounts(entry, names)) };
}

/**
 * Returns `json` with each bare count of a record written before counts moved into `counts` objects placed in its
 * section's `counts` under its current name, and the queue section's map of rows by type in `counts.rowsByType`.
 * Another section that already has `counts` is left as it is, so that validation rejects one that also has a bare
 * count.
 */
function upgradeRunRecord(json: unknown): unknown {
  if (!isRecord(json)) return json;
  return {
    ...json,
    ...upgradeSection(json, 'coverage', (section) =>
      moveCounts(section, { readable: 'readableFiles', read: 'filesRead' }),
    ),
    ...upgradeSection(json, 'merge', (section) => moveCounts(section, { items: 'items', untraced: 'untracedFlows' })),
    ...upgradeSection(json, 'baseline', (section) => upgradeEntries(section, 'tools', { results: 'results' })),
    ...upgradeSection(json, 'readingGuideInput', (section) => upgradeEntries(section, 'batches', { files: 'files' })),
    ...upgradeSection(json, 'challengeInput', (section) => upgradeEntries(section, 'batches', { rows: 'rows' })),
    ...upgradeSection(json, 'queue', wrapRowsByType),
  };
}

/** Returns `{ [key]: upgraded section }` when `record` has the section, and an empty object otherwise. */
function upgradeSection(
  record: Record<string, unknown>,
  key: string,
  upgrade: (section: unknown) => unknown,
): Record<string, unknown> {
  return Object.hasOwn(record, key) ? { [key]: upgrade(record[key]) } : {};
}

/** Returns a queue section whose `counts` is the map of rows by type with that map moved to `counts.rowsByType`. */
function wrapRowsByType(section: unknown): unknown {
  if (!isRecord(section) || !isRecord(section['counts']) || Object.hasOwn(section['counts'], 'rowsByType')) {
    return section;
  }
  return { ...section, counts: { rowsByType: section['counts'] } };
}

// endregion | Helpers

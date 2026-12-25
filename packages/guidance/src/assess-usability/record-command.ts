/** The usability helper's `record` command, which appends records to a report file. */

import path from 'node:path';

import { type AssessUsabilityResult, fail } from './cli-result.ts';
import { latestStage, viewAt } from './model.ts';
import { checkReport, readJson, readReport, replaceFile } from './report-files.ts';

/**
 * Appends the records of a file to a valid report file, skipping those that it already contains, and replaces the
 * file only when the result validates.
 */
export async function record(filePath: string, recordsPath: string): Promise<AssessUsabilityResult> {
  const report = await readReport(filePath);
  if ('ok' in report) {
    return report;
  }
  const json = await readJson(recordsPath);
  if ('ok' in json) {
    return json;
  }
  if (!Array.isArray(json.value)) {
    return fail('invalid-records', `${recordsPath} is not a JSON array of records`);
  }
  const seen = new Set(report.records.map((entry) => canonicalJson(entry)));
  const additions: unknown[] = [];
  const positions: number[] = [];
  for (const [position, entry] of json.value.entries()) {
    const key = canonicalJson(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    additions.push(entry);
    positions.push(position);
  }
  const combined = checkReport(filePath, {
    ...report,
    records: [...report.records, ...additions],
  });
  if ('ok' in combined) {
    return relocateRecordErrors(combined, report.records.length, positions);
  }
  if (additions.length > 0) {
    await replaceFile(path.resolve(filePath), `${JSON.stringify(combined, null, 2)}\n`);
  }
  const stage = latestStage(combined);
  return {
    ok: true,
    command: 'record',
    appended: additions.length,
    skipped: json.value.length - additions.length,
    stage,
    counts: viewAt(combined, stage).counts,
  };
}

// region | Helpers

/** Serializes a value with its object keys sorted, so that two records equal in content serialize identically. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    isPlainObject(item) ? Object.fromEntries(Object.entries(item).toSorted(([a], [b]) => (a < b ? -1 : 1))) : item,
  );
}

/** Returns whether a value is a JSON object rather than an array or a primitive. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Rewrites each error path into an appended record, `records[{index}]` of the combined list, to
 * `--records[{position}]`, the record's position in the records file.
 */
function relocateRecordErrors(
  result: AssessUsabilityResult,
  existingCount: number,
  positions: readonly number[],
): AssessUsabilityResult {
  if (result.ok || result.errors === undefined) {
    return result;
  }
  const errors = result.errors.map((error) => {
    const match = /^records\[(\d+)\]/.exec(error.path);
    const index = match?.[1];
    if (match === null || index === undefined) {
      return error;
    }
    const position = positions[Number(index) - existingCount];
    return position === undefined
      ? error
      : { ...error, path: `--records[${position}]${error.path.slice(match[0].length)}` };
  });
  return { ...result, errors };
}

// endregion | Helpers

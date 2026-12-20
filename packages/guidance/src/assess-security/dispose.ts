import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import type { RunRecord } from './run-record-schemas.ts';
import { type ResultsFile, ResultsFileSchema, type ScanResult } from './schemas.ts';

/**
 * Marks one saved result as dismissed, with its reason, in the results file that contains it, and returns the result
 * as it now stands. The other results are left unchanged.
 */
export function disposeLead(runDir: string, record: RunRecord, id: string, reason: string): ScanResult {
  if (reason.trim() === '') throw new CommandError('invalid-args', '--reason may not be empty');
  const tools = record.baseline?.tools ?? [];
  for (const tool of tools) {
    if (tool.output === null) continue;
    const file = path.join(runDir, tool.output);
    const document = readResults(file);
    const index = document.results.findIndex((result) => result.id === id);
    const found = document.results[index];
    if (found === undefined) continue;
    const dismissed: ScanResult = { ...found, disposition: 'dismissed', reason };
    const updated: ResultsFile = { ...document, results: document.results.with(index, dismissed) };
    writeFileSync(file, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
    return dismissed;
  }
  throw new CommandError('invalid-args', `no saved result has the ID ${id}`);
}

/** Reads and validates a results file. */
export function readResults(file: string): ResultsFile {
  const parsed = ResultsFileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) throw new CommandError('invalid-results', `${file} does not match the results schema`);
  return parsed.data;
}

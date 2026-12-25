/** Reads, validates, and replaces the report files and the records files that the usability helper's commands take. */
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { type AssessUsabilityResult, fail } from './cli-result.ts';
import type { Report } from './schema.ts';
import { validateReport } from './validate.ts';

/** Validates a parsed report file, returning the report or the failure. */
export function checkReport(filePath: string, value: unknown): Report | AssessUsabilityResult {
  const result = validateReport(value);
  if (!result.ok) {
    const count = result.errors.length;
    return fail('invalid-report', `${filePath} has ${count} invalid field${count === 1 ? '' : 's'}`, result.errors);
  }
  return result.report;
}

/** Reads and parses a JSON file, returning its value or the failure. */
export async function readJson(filePath: string): Promise<AssessUsabilityResult | { value: unknown }> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    return fail('unreadable-file', `${filePath} could not be read: ${describeError(error)}`);
  }
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    return fail('invalid-json', `${filePath} is not valid JSON: ${describeError(error)}`);
  }
}

/** Reads and validates a report file, returning the report or the failure. */
export async function readReport(filePath: string): Promise<Report | AssessUsabilityResult> {
  const json = await readJson(filePath);
  if ('ok' in json) {
    return json;
  }
  return checkReport(filePath, json.value);
}

/** Writes a file through a temporary sibling renamed over it, so that a failed write leaves the original whole. */
export async function replaceFile(filePath: string, content: string): Promise<void> {
  const temporary = `${filePath}.tmp-${process.pid}`;
  await writeFile(temporary, content, 'utf8');
  try {
    await rename(temporary, filePath);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

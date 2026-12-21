import { readFileSync } from 'node:fs';

import type { Report } from '../schema.ts';
import { validateReport } from '../validate.ts';

/** The path of the sample report file that every test of the helper reads. */
export const FIXTURE_REPORT_PATH = new URL('../__tests__/fixtures/report.json', import.meta.url);

/** Reads a fresh copy of the sample report file as parsed JSON, before validation. */
export function readFixtureJson(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(FIXTURE_REPORT_PATH, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError('the fixture report is not a JSON object');
  }
  return { ...parsed };
}

/** Reads a fresh copy of the sample report, validated. */
export function readFixtureReport(): Report {
  const result = validateReport(readFixtureJson());
  if (!result.ok) {
    throw new Error(`the fixture report is invalid: ${JSON.stringify(result.errors)}`);
  }
  return result.report;
}

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { type LensReport, LensReportSchema } from './input-schemas.ts';
import { readInput } from './read-input.ts';

/** The directory, inside the run directory, into which the lens agents write their reports. */
export const LENS_REPORTS_DIR = 'lenses';

/** A lens report with its name: its file name without `.json`, which prefixes its findings' references. */
export interface NamedLensReport {
  name: string;
  report: LensReport;
}

/** Reads and validates every lens report in the run directory, sorted by name. */
export function readLensReports(runDir: string): NamedLensReport[] {
  const directory = path.join(runDir, LENS_REPORTS_DIR);
  const files = existsSync(directory)
    ? readdirSync(directory)
        .filter((file) => file.endsWith('.json'))
        .toSorted()
    : [];
  if (files.length === 0) {
    throw new CommandError('invalid-input', `${directory} does not contain any lens report`);
  }
  return files.map((file) => ({
    name: file.slice(0, -'.json'.length),
    report: readInput(path.join(directory, file), LensReportSchema),
  }));
}

/** Lists the lens entries that a lens could not test, apart from those that the run did not route to any source. */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { type CoverageEntry, listUncovered } from './coverage.ts';
import { LensFindingsSchema } from './finding-schemas.ts';
import { readJsonFile } from './run-files.ts';
import { CoverageSchema } from './schemas.ts';

/** An entry that a lens could not test, with the lens's statement of what the answers lack. */
export interface UntestedEntry {
  lens: string;
  entry: string;
  missing: string;
}

/**
 * Reads the untested entries of every lens file against `coverage.json`. `untestable` lists those whose entry the run
 * routed to a source, which more collection may answer, and `uncovered` counts the others, which the report lists as
 * entries without a source.
 */
export function checkLenses(runDir: string): { untestable: UntestedEntry[]; uncovered: number } {
  const coverage = readJsonFile(path.join(runDir, 'coverage.json'), CoverageSchema, 'missing-coverage');
  const untested = listUntested(runDir);
  const untestable = selectUntestable(untested, coverage.entries);
  return { untestable, uncovered: untested.length - untestable.length };
}

/** Returns the untested entries of every lens file of the run, in the order of the files' names. */
export function listUntested(runDir: string): UntestedEntry[] {
  const lensDir = path.join(runDir, 'lenses');
  if (!existsSync(lensDir)) return [];
  return readdirSync(lensDir)
    .filter((name) => name.endsWith('.json'))
    .toSorted()
    .flatMap((name) => {
      const file = readJsonFile(path.join(lensDir, name), LensFindingsSchema, 'missing-lens-findings');
      return file.untested.map((item) => ({ lens: file.lens, ...item }));
    });
}

/**
 * Returns the untested entries that the coverage routes to a relay source or to a file source that the run reads.
 * Refuses an entry that the coverage does not contain.
 */
export function selectUntestable(
  untested: readonly UntestedEntry[],
  entries: readonly CoverageEntry[],
): UntestedEntry[] {
  const known = new Set(entries.map((entry) => entry.id));
  const unknown = untested.find((item) => !known.has(item.entry));
  if (unknown !== undefined) {
    throw new CommandError(
      'invalid-input',
      `${unknown.lens} lists ${unknown.entry} as untested, which the run's lenses do not contain`,
    );
  }
  const uncovered = new Set(listUncovered(entries).map((entry) => entry.id));
  return untested.filter((item) => !uncovered.has(item.entry));
}

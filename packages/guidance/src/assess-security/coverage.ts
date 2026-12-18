import { lstatSync } from 'node:fs';
import path from 'node:path';

import { isBinary } from './file-kind.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { findLockfiles } from './scanners/osv.ts';
import type { CoverageExclusion, CoverageRecord, ExportRecord } from './schemas.ts';

/**
 * Computes coverage over the exported files that a lens can read as text: Those absent from every report's files-read
 * list are unread, grouped by directory. Links, lockfiles, and binary files are outside coverage, each with its reason.
 */
export function computeCoverage(exported: ExportRecord, reports: readonly NamedLensReport[]): CoverageRecord {
  const lockfiles = new Set(findLockfiles(exported.files));
  const read = new Set(reports.flatMap(({ report }) => report.filesRead));
  const excluded: CoverageRecord['excluded'] = [];
  const readable: string[] = [];
  for (const file of exported.files) {
    const reason = findExclusion(path.join(exported.out, file), lockfiles.has(file));
    if (reason === undefined) readable.push(file);
    else excluded.push({ file, reason });
  }
  const unread = readable.filter((file) => !read.has(file));
  return {
    reports: reports.map(({ name }) => name),
    counts: { readableFiles: readable.length, filesRead: readable.length - unread.length },
    complete: unread.length === 0,
    groups: groupByDirectory(unread),
    excluded,
  };
}

// region | Helpers

/** Returns the reason that a file is outside coverage, checking link, lockfile, then binary, or undefined. */
function findExclusion(absolute: string, isLockfile: boolean): CoverageExclusion | undefined {
  if (lstatSync(absolute).isSymbolicLink()) return 'link';
  if (isLockfile) return 'lockfile';
  if (isBinary(absolute)) return 'binary';
  return undefined;
}

/** Groups files by their POSIX directory, `.` for the root, with the directories and their files sorted. */
function groupByDirectory(files: readonly string[]): CoverageRecord['groups'] {
  const groups = Map.groupBy(files, (file) => path.posix.dirname(file));
  return groups
    .keys()
    .toArray()
    .toSorted()
    .map((directory) => ({
      directory,
      files: (groups.get(directory) ?? []).toSorted(),
    }));
}

// endregion | Helpers

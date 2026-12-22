/**
 * The categories of the stage 5 queue: the details that the lens files state for each category that a merged item's
 * label names.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { describeLensSource, type LensFile, type LensSource, readLensFiles } from './lens-file.ts';
import type { NamedLensReport } from './lens-reports.ts';
import type { MergedFile } from './merge-schemas.ts';
import type { QueueCategory } from './queue-schemas.ts';

/**
 * Builds each category that a merged item's label or labels name, sorted by label, from the lens file of a report
 * whose findings give that label or of a carried or added item that has it. An entry ID that the lens file lacks is
 * `invalid-input`.
 */
export function buildCategories(
  merged: MergedFile,
  reports: readonly NamedLensReport[],
  lenses: ReadonlyMap<string, LensFile>,
): QueueCategory[] {
  const categories = new Map<string, QueueCategory>();
  for (const { label, entry, lensPath, source } of listCategorySources(merged, reports)) {
    if (categories.has(label)) continue;
    const lens = lenses.get(lensPath);
    if (lens === undefined) throw new Error(`the lens file ${lensPath} was not read`);
    const details = lens.entries.get(entry);
    if (details === undefined) {
      throw new CommandError(
        'invalid-input',
        `the lens file ${lensPath}, named by ${describeLensSource(source)}, does not contain the entry ${entry}`,
      );
    }
    categories.set(label, {
      label,
      entry,
      name: details.name,
      lookFor: details.lookFor,
      cwes: details.cwes,
      sources: lens.sources,
      entrySource: details.source,
    });
  }
  return categories
    .values()
    .toArray()
    .toSorted((left, right) => compareText(left.label, right.label));
}

/**
 * Lists the lens files that the queue's categories need, each with the first source that names it: the lenses of the
 * reports whose findings give a merged item's label, then those of the carried and the added items.
 */
export function listCategoryLenses(merged: MergedFile, reports: readonly NamedLensReport[]): Map<string, LensSource> {
  const lenses = new Map<string, LensSource>();
  for (const { lensPath, source } of listCategorySources(merged, reports)) {
    if (!lenses.has(lensPath)) lenses.set(lensPath, source);
  }
  return lenses;
}

/**
 * Reads the lens files that the queue's categories need, per `listCategoryLenses`, resolving a relative lens path
 * against the directory of `brief`. A brief that does not exist is `invalid-input`.
 */
export function readCategoryLenses(
  merged: MergedFile,
  reports: readonly NamedLensReport[],
  brief: string,
): Map<string, LensFile> {
  if (!existsSync(brief)) throw new CommandError('invalid-input', `the brief ${brief} does not exist`);
  return readLensFiles(listCategoryLenses(merged, reports), path.dirname(brief));
}

// region | Helpers

/** Compares two strings by code point, so that the order does not depend on the locale. */
function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Lists each finding of the reports whose label a merged item has as its label or among its labels, in report order,
 * then each carried or added item, in item order, each with its label, its entry, its lens path, and what names that
 * lens.
 */
function listCategorySources(
  merged: MergedFile,
  reports: readonly NamedLensReport[],
): Array<{ label: string; entry: string; lensPath: string; source: LensSource }> {
  const labels = new Set(merged.items.flatMap((item) => [item.label, ...item.labels]));
  const findings = reports.flatMap(({ name, report }) =>
    report.findings
      .map((finding) => ({
        label: `${report.lens.label} ${finding.entry}`,
        entry: finding.entry,
        lensPath: report.lens.path,
        source: { report: name },
      }))
      .filter(({ label }) => labels.has(label)),
  );
  const stated = merged.items.flatMap(({ id, label, carried, added }) => [
    ...(carried === undefined
      ? []
      : [{ label, entry: carried.entry, lensPath: carried.lens, source: { finding: carried.finding } }]),
    ...(added === undefined ? [] : [{ label, entry: added.entry, lensPath: added.lens, source: { added: id } }]),
  ]);
  return [...findings, ...stated];
}

// endregion | Helpers

/** Resolves the lens evidence behind a merged item: its source findings, its label source, and its lens entry. */
import { CommandError } from './command-error.ts';
import type { LensFinding, LensReport } from './input-schemas.ts';
import { type LensFile, listReferences } from './lens-file.ts';
import type { NamedLensReport } from './lens-reports.ts';

/** One source finding of a merged item, with the report that contains it. */
export interface ItemSource {
  reference: string;
  report: LensReport;
  finding: LensFinding;
}

/**
 * Returns the lens entry under which the label source reports its finding, with the references that a finding under
 * it cites: the lens's sources, then the entry's CWEs. An entry that the lens file lacks is `invalid-input`.
 */
export function resolveLensEntry(
  labelSource: ItemSource,
  lenses: ReadonlyMap<string, LensFile>,
): { entry: string; name: string; references: string[] } {
  const { entry } = labelSource.finding;
  const lensPath = labelSource.report.lens.path;
  const lens = lenses.get(lensPath);
  if (lens === undefined) throw new Error(`the lens ${lensPath} was not read`);
  const lensEntry = lens.entries.get(entry);
  if (lensEntry === undefined) throw new CommandError('invalid-input', `the lens ${lensPath} has no entry ${entry}`);
  return { entry, name: lensEntry.name, references: listReferences(lens, lensEntry) };
}

/**
 * Resolves each source reference of the item `id` to its report and finding, and returns them with the label source:
 * the first source whose lens is not supplementary, or the first source. A reference that no report contains is
 * `invalid-input`.
 */
export function resolveItemSources(
  id: string,
  references: readonly string[],
  reports: readonly NamedLensReport[],
): { sources: ItemSource[]; labelSource: ItemSource } {
  const sources = references.map((reference) => findSource(reference, reports));
  const labelSource = sources.find(({ report }) => !isSupplementary(report)) ?? sources[0];
  if (labelSource === undefined) throw new Error(`${id} has no source`);
  return { sources, labelSource };
}

// region | Helpers

/** Finds the report and the finding that a `{report}/{id}` reference names. */
function findSource(reference: string, reports: readonly NamedLensReport[]): ItemSource {
  const separator = reference.indexOf('/');
  const name = reference.slice(0, separator);
  const id = reference.slice(separator + 1);
  const report = reports.find((candidate) => candidate.name === name)?.report;
  const finding = report?.findings.find((candidate) => candidate.id === id);
  if (report === undefined || finding === undefined) {
    throw new CommandError('invalid-input', `no lens report contains the finding ${reference}`);
  }
  return { reference, report, finding };
}

/** Returns whether a report's lens is the supplementary one, whose findings never give an item its label. */
function isSupplementary(report: LensReport): boolean {
  return report.lens.standard === 'Supplementary';
}

// endregion | Helpers

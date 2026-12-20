/** Builds the observation that `merge` records for each merged item. */
import { resolveItemSources, resolveLensEntry } from './finding-evidence.ts';
import type { LensEntries } from './lens-entries.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { listLocations } from './locations.ts';
import type { MergedItem } from './merge-schemas.ts';
import type { RecordInput } from './records-schemas.ts';
import { HELPER } from './records-seal.ts';

type ObservationInput = Extract<RecordInput, { type: 'observation' }>;

/**
 * Builds one observation per merged item, `O{nn}` for `M{nn}`, with the item's label, locations, and flaw, and the lens
 * entry, attack path, fix, and references of its label source.
 */
export function buildObservations(
  items: readonly MergedItem[],
  reports: readonly NamedLensReport[],
  lenses: ReadonlyMap<string, LensEntries>,
): ObservationInput[] {
  return items.map((item) => {
    const { labelSource } = resolveItemSources(item.id, item.sources, reports);
    const { entry, references } = resolveLensEntry(labelSource, lenses);
    return {
      type: 'observation',
      by: HELPER,
      observation: `O${item.id.slice(1)}`,
      label: item.label,
      entry,
      file: item.file,
      startLine: item.startLine,
      endLine: item.endLine,
      locations: listLocations(item),
      flaw: item.flaw,
      attackPath: labelSource.finding.attackPath,
      fix: labelSource.finding.fix,
      references,
      sources: [...item.sources],
      carriedFrom: null,
    };
  });
}

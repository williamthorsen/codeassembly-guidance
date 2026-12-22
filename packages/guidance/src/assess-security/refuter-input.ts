import type { Position } from './input-schemas.ts';
import { listLocations } from './locations.ts';
import type { MergedFile } from './merge-schemas.ts';

/** One item as the refuter sees it: what it needs to argue against the flaw, and nothing about its sources. */
export interface RefuterItem {
  id: string;
  label: string;
  severities: Array<{ severity: string; likelihood: number; impact: number; condition: string | null }>;
  file: string;
  startLine: number;
  endLine: number | null;
  /** Every location of the flaw, the primary location first: the instances of the one flaw. */
  locations: Position[];
  flaw: string;
}

/** Projects the merged items onto the refuter's input: label, severities, locations, and the flaw in one sentence. */
export function buildRefuterInput(merged: Pick<MergedFile, 'items'>): RefuterItem[] {
  return merged.items.map((item) => {
    const { id, label, severities, file, startLine, endLine, flaw } = item;
    const locations = listLocations(item).map((location) => ({
      file: location.file,
      startLine: location.startLine,
      endLine: location.endLine,
    }));
    return {
      id,
      label,
      severities: severities.map(({ severity, likelihood, impact, condition }) => ({
        severity,
        likelihood,
        impact,
        condition,
      })),
      file,
      startLine,
      endLine,
      locations,
      flaw,
    };
  });
}

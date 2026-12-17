import type { MergedFile } from './schemas.ts';

/** One item as the refuter sees it: everything that it needs to argue against the flaw, and nothing about its sources. */
export interface RefuterItem {
  id: string;
  label: string;
  severities: Array<{ severity: string; likelihood: number; impact: number; condition: string | null }>;
  file: string;
  startLine: number;
  endLine: number | null;
  flaw: string;
}

/** Projects the merged items onto the refuter's input: label, severities, location, and the flaw in one sentence. */
export function buildRefuterInput(merged: MergedFile): RefuterItem[] {
  return merged.items.map(({ id, label, severities, file, startLine, endLine, flaw }) => ({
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
    flaw,
  }));
}

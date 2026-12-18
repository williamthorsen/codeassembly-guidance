import { readFileSync } from 'node:fs';
import path from 'node:path';

import { type FlaggedLines, renderSource } from './masked-view.ts';
import { findClasses, PERSONAL_DATA_CLASSES, type PersonalDataClass } from './personal-data.ts';
import type { ScanFinding } from './scanners/scanner.ts';
import type { ExportRecord } from './schemas.ts';

/** The `detail` of a personal-data result that `show` would leave visible. */
export const VISIBLE_DETAIL = 'visible in show';

/**
 * Marks each personal-data finding whose match `show` would leave visible, by setting its `detail` to `VISIBLE_DETAIL`.
 * Each file is rendered whole, as `show` renders it with the run's flagged lines and reveal switch, because a literal
 * opened on an earlier line changes how a later line renders.
 */
export function markVisibleFindings(
  exported: ExportRecord,
  findings: readonly ScanFinding[],
  flagged: FlaggedLines,
  revealFlagged: boolean,
): ScanFinding[] {
  const rendered = new Map<string, string[]>();
  return findings.map((finding) => {
    const dataClass = PERSONAL_DATA_CLASSES.find((candidate) => candidate === finding.rule);
    if (finding.file === null || finding.startLine === null || dataClass === undefined) return finding;
    let lines = rendered.get(finding.file);
    if (lines === undefined) {
      const content = readFileSync(path.join(exported.out, finding.file), 'utf8');
      lines = renderSource(content, flagged.get(finding.file), revealFlagged).map(({ text }) => text);
      rendered.set(finding.file, lines);
    }
    const text = lines[finding.startLine - 1] ?? '';
    return isVisibleInRendering(text, dataClass) ? { ...finding, detail: VISIBLE_DETAIL } : finding;
  });
}

/** Reports whether a rendered line still contains a match of `dataClass` once every `«…»` mask is set aside. */
export function isVisibleInRendering(text: string, dataClass: PersonalDataClass): boolean {
  return findClasses(text.replaceAll(/«[^»]*»/g, ' '), [dataClass]).length > 0;
}

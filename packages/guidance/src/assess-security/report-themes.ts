/**
 * The themes of a report: the root causes that group the final findings, as the report notes state them, ordered and
 * rated from the findings, and rendered as the `themes` block.
 */
import { z } from 'zod';

import { SEVERITIES, type Severity } from './input-schemas.ts';
import { RowIdSchema } from './queue-input-schemas.ts';
import type { ReportFinding } from './report-finding.ts';
import { endSentence, formatFindingHeading, NONE } from './report-format.ts';

/** A theme of the report notes, as the run states it. */
const ThemeSchema = z.strictObject({
  id: z.string().regex(/^T\d{2}$/, 'expected T followed by two digits'),
  rootCause: z.string().trim().min(1).describe("The root cause that the theme's findings share."),
  findings: z.array(RowIdSchema).min(1).describe('Each final finding that the root cause explains.'),
  fix: z.string().trim().min(1).describe('The fix that resolves the findings together.'),
});

/**
 * The report notes' `themes`: each a root cause, the final findings that it explains, and the fix that resolves them
 * together. It refuses a duplicate theme ID and a finding listed in two themes.
 */
export const ThemesSchema = z
  .array(ThemeSchema)
  .superRefine(checkThemes)
  .optional()
  .describe('The root causes that group the final findings; every final finding is in one, from brief 27.');

/**
 * Orders the themes by the highest severity of their findings, then ID, each listing its findings in the report's
 * order, which puts the highest severity first.
 */
export function buildThemes(themes: Themes | undefined, findings: readonly ReportFinding[]): ReportTheme[] {
  const indexOf = new Map(findings.map(({ id }, index) => [id, index]));
  const built = (themes ?? []).map((theme) => {
    const ordered = theme.findings.toSorted((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
    const highest = findings[indexOf.get(ordered[0] ?? '') ?? -1];
    return { ...theme, findings: ordered, severity: highest?.severity ?? 'low' };
  });
  return built.toSorted(
    (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || compareIds(a.id, b.id),
  );
}

/** Renders each theme, with its highest severity, its root cause, its findings by their headings, and its fix. */
export function renderThemes(themes: readonly ReportTheme[], findings: readonly ReportFinding[]): string {
  if (themes.length === 0) return NONE;
  const findingOf = new Map(findings.map((finding) => [finding.id, finding]));
  return themes
    .map(({ id, rootCause, findings: themed, fix, severity }) => {
      const listed = themed.map((finding) => {
        const found = findingOf.get(finding);
        return found === undefined ? finding : formatFindingHeading(found);
      });
      return [
        `- **${id}**, ${severity}: ${endSentence(rootCause)}`,
        `  - Findings: ${listed.join('; ')}`,
        `  - Fix: ${endSentence(fix)}`,
      ].join('\n');
    })
    .join('\n');
}

/** A theme of the report notes, with the highest severity of its findings, which it lists in the report's order. */
export interface ReportTheme {
  id: string;
  rootCause: string;
  findings: string[];
  fix: string;
  severity: Severity;
}

/** The report notes' themes, when the notes state them. */
export type Themes = Array<z.infer<typeof ThemeSchema>>;

// region | Helpers

/** Refuses a duplicate theme ID, and a finding listed in two themes. */
function checkThemes(themes: Themes, context: z.RefinementCtx): void {
  const ids = new Set<string>();
  const themeOf = new Map<string, string>();
  for (const [index, { id, findings }] of themes.entries()) {
    if (ids.has(id)) context.addIssue({ code: 'custom', path: [index, 'id'], message: `duplicate ID ${id}` });
    ids.add(id);
    for (const [at, finding] of findings.entries()) {
      const other = themeOf.get(finding);
      if (other !== undefined) {
        context.addIssue({
          code: 'custom',
          path: [index, 'findings', at],
          message: `${finding} is in ${other} and ${id}`,
        });
      }
      themeOf.set(finding, id);
    }
  }
}

/** Compares two IDs by JavaScript's default string order. */
function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// endregion | Helpers

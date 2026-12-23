/** The checks of a rendered deliverable's facts against the report from which it was rendered. */
import { SEVERITIES, type Severity } from './input-schemas.ts';
import { type ReportResult, SEVERITY_RANK } from './report.ts';
import type { ReportBlock } from './report-template.ts';

/** A disagreement between the deliverable and the run, or a part of the deliverable that the check could not read. */
export interface DeliverableProblem {
  kind: DeliverableProblemKind;
  /** The block of the deliverable, or the field of the report notes as a path such as `themes[2].fix`. */
  where: string;
  found: string;
  expected?: string;
}

export type DeliverableProblemKind =
  | 'card'
  | 'count'
  | 'internal-id'
  | 'process-word'
  | 'severity-count'
  | 'summary-row'
  | 'theme-membership'
  | 'theme-severity'
  | 'unknown-finding'
  | 'unreadable';

/** The blocks whose rendered facts the check reads, in the deliverable's order. */
export const CHECKED_BLOCKS: readonly ReportBlock[] = [
  'executive-summary',
  'themes',
  'summary-of-findings',
  'detailed-findings',
];

/**
 * Checks each block of `CHECKED_BLOCKS` that the template places against the report: the severity counts, each
 * theme's highest severity and the findings that it lists, and a summary row and a card for each finding. A placed
 * block whose section or expected markup the HTML lacks is an `unreadable` problem.
 */
export function checkRenderedFacts(
  html: string,
  report: ReportResult,
  placed: ReadonlySet<ReportBlock>,
): DeliverableProblem[] {
  return CHECKED_BLOCKS.filter((block) => placed.has(block)).flatMap((block) => {
    const section = findSection(html, block);
    if (section === undefined) return [unreadable(block, 'the block has no section')];
    return BLOCK_CHECKS[block]?.(section, report) ?? [];
  });
}

// region | Helpers

/** The check of each block, from the block's section. */
const BLOCK_CHECKS: Partial<Record<ReportBlock, (section: string, report: ReportResult) => DeliverableProblem[]>> = {
  'detailed-findings': (section, report) => {
    const expected = [
      ...report.findings.map(({ id }) => id),
      ...report.resolved.filter(({ setByThisRun }) => setByThisRun).map(({ id }) => id),
    ];
    return checkOnce('card', 'detailed-findings', expected, listIds(section, CARD_PATTERN));
  },
  'executive-summary': checkSeverityCounts,
  'summary-of-findings': (section, report) => {
    const expected = [...report.findings, ...report.resolved].map(({ id }) => id);
    return checkOnce('summary-row', 'summary-of-findings', expected, listIds(section, ROW_PATTERN));
  },
  themes: checkThemes,
};

/** The opening of a finding card, whose group is the ID that starts the card's heading. */
const CARD_PATTERN = /<article class="card">\n<h4>(M\d{2,}):/g;

/** A severity's badge, whose group is the severity's class. */
const BADGE_PATTERN = /<span class="badge badge-([a-z]+)">/;

/** A row of the severity table, whose groups are the severity and its count. */
const COUNT_ROW_PATTERN =
  /<tr><td><span class="badge badge-([a-z]+)">[^<]*<\/span><\/td><td class="count">(\d+)<\/td><\/tr>/g;

/** A theme of the themes section. */
const THEME_PATTERN = /<div class="theme">([\s\S]*?)<\/div>/g;

/** A finding named in a list, whose group is its ID. */
const LIST_ITEM_PATTERN = /<li>(M\d{2,}):/g;

/** A summary row that names a finding, whose group is its ID. */
const ROW_PATTERN = /<tr><td>(M\d{2,}):/g;

/** Reports each expected ID that the list does not contain exactly once, and each ID that it contains unexpectedly. */
function checkOnce(
  kind: DeliverableProblemKind,
  where: string,
  expected: readonly string[],
  found: readonly string[],
): DeliverableProblem[] {
  const tally = countIds(found);
  const wanted = new Set(expected);
  return [
    ...expected
      .filter((id) => tally.get(id) !== 1)
      .map((id) => ({ kind, where, found: `${id} appears ${tally.get(id) ?? 0} times`, expected: `${id} once` })),
    ...tally
      .keys()
      .filter((id) => !wanted.has(id))
      .map((id) => ({ kind, where, found: `${id}, which is not a finding of the report`, expected: 'none' })),
  ];
}

/** Checks the severity table of the executive summary against the report's count of findings of each severity. */
function checkSeverityCounts(section: string, report: ReportResult): DeliverableProblem[] {
  const rows = new Map(
    section.matchAll(COUNT_ROW_PATTERN).map((match): [string, number] => [match[1] ?? '', Number(match[2] ?? '')]),
  );
  if (rows.size === 0) return [unreadable('executive-summary', 'the section has no severity table')];
  return SEVERITIES.map((severity) => ({
    severity,
    found: rows.get(severity),
    expected: report.findings.filter((finding) => finding.severity === severity).length,
  }))
    .filter(({ found, expected }) => found !== expected)
    .map(({ severity, found, expected }) => ({
      kind: 'severity-count' as const,
      where: 'executive-summary',
      found: `${severity}: ${found ?? 'no row'}`,
      expected: `${severity}: ${expected}`,
    }));
}

/**
 * Checks each rendered theme, in the report's order of themes, for the highest severity of its findings, and checks
 * that every final finding appears in exactly one theme.
 */
function checkThemes(section: string, report: ReportResult): DeliverableProblem[] {
  const rendered = section
    .matchAll(THEME_PATTERN)
    .map((match) => match[1] ?? '')
    .toArray();
  if (rendered.length !== report.themes.length) {
    return [
      unreadable('themes', `the section has ${rendered.length} themes, and the report has ${report.themes.length}`),
    ];
  }
  const severityOf = new Map(report.findings.map(({ id, severity }) => [id, severity]));
  const severities = report.themes
    .map((theme, index) => ({
      index,
      found: BADGE_PATTERN.exec(rendered[index] ?? '')?.[1],
      expected: findHighest(theme.findings.map((id) => severityOf.get(id))),
    }))
    .filter(({ found, expected }) => found !== expected)
    .map(({ index, found, expected }) => ({
      kind: 'theme-severity' as const,
      where: `themes: theme ${index + 1}`,
      found: found ?? 'no severity',
      expected: expected ?? 'none',
    }));
  const listed = rendered.flatMap((theme) => listIds(theme, LIST_ITEM_PATTERN));
  const membership = checkOnce(
    'theme-membership',
    'themes',
    report.findings.map(({ id }) => id),
    listed,
  );
  return [...severities, ...membership];
}

/** Counts each ID's occurrences. */
function countIds(ids: readonly string[]): Map<string, number> {
  const tally = new Map<string, number>();
  for (const id of ids) tally.set(id, (tally.get(id) ?? 0) + 1);
  return tally;
}

/** Returns the highest of the severities, ignoring an unknown one, or undefined when none is known. */
function findHighest(severities: ReadonlyArray<Severity | undefined>): Severity | undefined {
  return severities
    .filter((severity) => severity !== undefined)
    .toSorted((a, b) => SEVERITY_RANK[a] - SEVERITY_RANK[b])[0];
}

/** Returns the body of the section whose ID is the block's, or undefined when the HTML does not contain one. */
function findSection(html: string, block: ReportBlock): string | undefined {
  const start = html.indexOf(`<section id="${block}">`);
  if (start === -1) return undefined;
  const end = html.indexOf('</section>', start);
  return end === -1 ? undefined : html.slice(start, end);
}

/** Lists the IDs that the pattern's first group captures, in order. */
function listIds(text: string, pattern: RegExp): string[] {
  return text
    .matchAll(pattern)
    .map((match) => match[1])
    .filter((id) => id !== undefined)
    .toArray();
}

/** Builds an `unreadable` problem for a block. */
function unreadable(block: ReportBlock, found: string): DeliverableProblem {
  return { kind: 'unreadable', where: block, found };
}

// endregion | Helpers

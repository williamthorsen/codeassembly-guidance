/** Renders the sections of the internal customer-insights report, `report.md`. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { extractSection } from '../lib/markdown-sections.ts';
import { listOpenFlags } from './check-answers.ts';
import { collapseWhitespace } from './check-codings.ts';
import { listUntested, selectUntestable } from './check-lenses.ts';
import { buildCoverage, listUncovered } from './coverage.ts';
import { type FigureEvidence, isThemeEvidence, type TableEvidence } from './finding-schemas.ts';
import { describeMetricUnit } from './metric-unit.ts';
import type { ADDRESSEES, ReportNotes } from './report-notes-schemas.ts';
import type { RankedFinding } from './review.ts';
import { getSourceFormat } from './run-files.ts';
import { CONTEXT_ITEMS, type Inputs } from './schemas.ts';
import { escapeTableCell } from './table-cell.ts';
import { describeCitedTheme, resolveThemeEvidence } from './theme-evidence.ts';

/** Reads a `##` section of the brief, so that the report states the brief's own definitions. */
export function readBriefSection(data: ReportData, heading: string): string {
  const section = extractSection({ text: data.brief, heading });
  if (section === null) throw new CommandError('invalid-input', `the brief does not contain a "${heading}" section`);
  return section;
}

/** Renders each checklist item with its value and its source. */
export function renderContext(data: ReportData): string {
  const rows = CONTEXT_ITEMS.map((item) => {
    const entry = data.inputs.context[item];
    const source =
      entry.openQuestion === null
        ? entry.source
        : `open question to ${entry.openQuestion.source} (${entry.openQuestion.question})`;
    return `| \`${item}\` | ${escapeTableCell(entry.value ?? 'not settled')} | ${escapeTableCell(source)} |`;
  });
  return ['| Item | Value | Source |', '| --- | --- | --- |', ...rows].join('\n');
}

/**
 * Renders each ranked finding in full, with the caveat that the report notes give it. A cited theme shows its count
 * against the customer conversations, and beneath it the excerpts that the review kept.
 */
export function renderDetails(data: ReportData): string {
  if (data.ranked.length === 0) return 'The review did not confirm any finding.';
  return data.ranked
    .map(({ finding, claim, meaning, refutation, disposition, strength, impact, excerpts }) =>
      [
        `### ${finding.id}: ${claim}`,
        '',
        meaning,
        '',
        ...(claim === finding.claim ? [] : [`- **Lens's claim**: ${finding.claim}`]),
        `- **Metric**: ${finding.metric.name}, counting ${describeMetricUnit(finding.metric)}, ${finding.metric.window.from} to ${finding.metric.window.to}: ${finding.metric.value}`,
        `- **Evidence**: ${finding.evidence
          .map((item) =>
            isThemeEvidence(item)
              ? describeCitedTheme(resolveThemeEvidence(data.runDir, finding.id, item))
              : describeEvidence(item),
          )
          .join('; ')}`,
        ...excerpts
          .filter((excerpt) => !excerpt.removed)
          .map(
            (excerpt) =>
              `  > ${collapseWhitespace(excerpt.text)} (${excerpt.source} ${excerpt.theme}, ${excerpt.conversation})\n`,
          ),
        `- **Evidence strength**: ${strength}; **impact**: ${impact}; **research question**: ${finding.impact.question}`,
        `- **Refutation**: ${refutation.verdict}. ${refutation.argument}`,
        ...refutation.tests.map((test) => `  - ${test.test}: ${test.result}. ${test.argument}`),
        `- **Disposition**: ${disposition.disposition}. ${disposition.reason}`,
        `- **Caveat**: ${data.notes.caveats.find((entry) => entry.finding === finding.id)?.caveat ?? 'none'}`,
        `- **Next step**: ${finding.nextStep}`,
      ].join('\n'),
    )
    .join('\n\n');
}

/** Renders the header: the run, the ticket, the brief's version, the window, and the date. */
export function renderHeader(data: ReportData): string {
  return renderList([
    `**Run**: ${path.basename(data.runDir)}`,
    `**Ticket**: ${data.inputs.ticket}`,
    `**Brief version**: ${data.briefVersion}`,
    `**Window**: ${data.inputs.context.window.value ?? 'not settled'}`,
    `**Sources**: ${data.inputs.sources.map((source) => `${source.name} (${source.domain}, ${source.kind})`).join(', ')}`,
    `**Rendered**: ${data.now.toISOString().slice(0, 10)}`,
  ]);
}

/**
 * Renders the notes' study limitations, the sources set aside, the lenses and entries that the run did not cover, the
 * entries that a lens could not test although the run routed them to a source, the open flags, the unsettled
 * checklist items, and the notes' open questions by addressee.
 */
export function renderLimitations(data: ReportData): string {
  const flags = listOpenFlags(data.runDir).map(
    (flag) => `${flag.source} ${flag.question}: ${flag.kind} (${flag.detail})`,
  );
  const unsettled = CONTEXT_ITEMS.filter((item) => data.inputs.context[item].value === null).map(
    (item) => `\`${item}\` was not settled by the ticket, the developer, or a source.`,
  );
  const setAside = data.inputs.sources
    .filter((source) => source.kind === 'file' && getSourceFormat(source) === 'other')
    .map((source) => `${source.name} (file, ${source.access}): the helper cannot read its format.`);
  const lenses = data.inputs.lenses.map((lens) => ({
    lens,
    entries: buildCoverage({ ...data.inputs, lenses: [lens] }, data.briefPath),
  }));
  const coverage = lenses.flatMap(({ entries }) => entries);
  const unreported = lenses
    .filter(({ lens }) => !existsSync(path.join(data.runDir, 'lenses', `${path.basename(lens, '.md')}.json`)))
    .map(
      ({ lens, entries }) =>
        `${entries[0]?.lens ?? lens}: the run did not read the answers through this lens, so the report does not contain its findings.`,
    );
  const uncovered = listUncovered(coverage).map(
    (entry) => `${entry.id} (${entry.lens}: ${entry.name}), which the domain ${entry.domains.join(' or ')} can answer.`,
  );
  const untestable = selectUntestable(listUntested(data.runDir), coverage).map(
    (item) => `${item.entry} (${item.lens}): ${item.missing}`,
  );
  const sections = [
    ['Study limitations', data.notes.studyLimitations],
    ['Sources set aside', setAside],
    ['Lenses that did not report', unreported],
    ['Lens entries that the run could not ask or read any source about', uncovered],
    ['Lens entries that a lens could not test', untestable],
    ['Open answer flags', flags],
    ['Unsettled context', unsettled],
    ['Open questions for the product owner', listOpenQuestions(data.notes, 'product-owner')],
    ['Open questions for a source', listOpenQuestions(data.notes, 'source')],
  ] as const;
  return sections
    .map(([heading, items]) => `### ${heading}\n\n${items.length === 0 ? 'None.' : renderList(items)}`)
    .join('\n\n');
}

/** Renders a Markdown list. */
export function renderList(items: readonly string[]): string {
  return items.length === 0 ? 'None.' : items.map((item) => `- ${item}`).join('\n');
}

/** Renders the rejected findings with the developer's reasons. */
export function renderRejected(data: ReportData): string {
  return renderList(
    data.rejected.map(({ finding, disposition }) => `${finding.id}: ${finding.claim} Rejected: ${disposition.reason}`),
  );
}

/**
 * Renders each research question with its answer and the claims of the findings that support it, under a `###`
 * heading.
 */
export function renderResearchQuestions(data: ReportData): string {
  const claims = new Map(data.ranked.map((entry) => [entry.finding.id, entry.claim]));
  return data.notes.researchQuestions
    .map(({ question, answer, findings }) =>
      [
        `### ${question}`,
        '',
        answer,
        '',
        findings.length === 0
          ? 'No finding supports this answer.'
          : renderList(findings.map((id) => `${id}: ${claims.get(id) ?? ''}`)),
      ].join('\n'),
    )
    .join('\n\n');
}

/** Renders the ranked findings as a table. */
export function renderSummary(data: ReportData): string {
  if (data.ranked.length === 0) return 'The review did not confirm any finding.';
  const rows = data.ranked.map(
    ({ finding, claim, strength, impact, priority }) =>
      `| ${finding.id} | ${escapeTableCell(claim)} | ${describeMetricUnit(finding.metric)} | ${strength} | ${impact} | ${priority} |`,
  );
  return [
    '| ID | Claim | Counts | Evidence strength | Impact | Priority |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

/** Renders the study's terms from the report notes, then the brief's own terms. */
export function renderTerms(data: ReportData): string {
  const terms = data.notes.terms.map(
    ({ term, definition, findings }) =>
      `**${term}**: ${definition}${findings.length === 0 ? '' : ` (${findings.join(', ')})`}`,
  );
  return `### Terms of this study\n\n${renderList(terms)}\n\n### Terms of the procedure\n\n${readBriefSection(data, 'Terms')}`;
}

/** What every block reads. */
export interface ReportData {
  runDir: string;
  brief: string;
  briefPath: string;
  briefVersion: number;
  inputs: Inputs;
  notes: ReportNotes;
  ranked: RankedFinding[];
  rejected: RankedFinding[];
  now: Date;
}

// region | Helpers

/**
 * Describes what a finding cites of an answer: a figure by its name, and a table by its name with the row and the
 * column that the finding cites of it, when it cites one.
 */
function describeEvidence(item: FigureEvidence | TableEvidence): string {
  if ('figure' in item) return `${item.source} ${item.question} (${item.figure})`;
  const cell = [item.row, item.column].filter((label) => label !== undefined).join(', ');
  return `${item.source} ${item.question} (table ${item.table}${cell === '' ? '' : `: ${cell}`})`;
}

/** Lists the notes' open questions for one addressee, each with the findings that it affects. */
function listOpenQuestions(notes: ReportNotes, addressee: (typeof ADDRESSEES)[number]): string[] {
  return notes.openQuestions
    .filter((entry) => entry.addressee === addressee)
    .map((entry) => `${entry.question}${entry.findings.length === 0 ? '' : ` (affects ${entry.findings.join(', ')})`}`);
}

// endregion | Helpers

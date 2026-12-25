/** Renders the customer-insights report from the disposed findings, the run's records, and a template. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { extractSection } from '../lib/markdown-sections.ts';
import {
  listTemplateBlocks,
  listTemplateSections,
  readReportTemplate,
  renderTemplate,
  type ReportTemplate,
  type TemplateSpec,
} from '../lib/report-template.ts';
import { listOpenFlags } from './check-answers.ts';
import { collapseWhitespace } from './check-codings.ts';
import { listUntested, selectUntestable } from './check-lenses.ts';
import { CLIENT_BLOCKS, type ClientBlock, renderClientReport, REQUIRED_CLIENT_BLOCKS } from './client-report.ts';
import { renderCodedThemes } from './coded-themes.ts';
import { buildCoverage, listUncovered } from './coverage.ts';
import { describeMetricUnit } from './metric-unit.ts';
import { listFindingTexts, type NamedText, requireNoPersonalData } from './personal-data-texts.ts';
import { renderQuestionLog } from './question-log.ts';
import { buildFindingIdPattern, checkReportNotes, listTexts } from './report-notes.ts';
import { type ADDRESSEES, type ReportNotes, ReportNotesSchema } from './report-notes-schemas.ts';
import { type RankedFinding, rankFindings, readReview } from './review.ts';
import {
  getSourceFormat,
  readBriefVersion,
  readInputs,
  readJsonFile,
  readRunRecord,
  writeRunRecord,
} from './run-files.ts';
import { CONTEXT_ITEMS, type FigureEvidence, type Inputs, isThemeEvidence, type TableEvidence } from './schemas.ts';
import { escapeTableCell } from './table-cell.ts';
import { describeCitedTheme, resolveThemeEvidence } from './theme-evidence.ts';

/** The blocks of the internal report, which a `default` template places. */
const DEFAULT_BLOCKS = [
  'header',
  'executive-summary',
  'research-questions',
  'context',
  'terms',
  'summary-of-findings',
  'detailed-findings',
  'recommendations',
  'limitations-and-open-questions',
  'evidence-scale',
  'other-findings',
  'coded-themes',
  'question-log',
] as const;

type DefaultBlock = (typeof DEFAULT_BLOCKS)[number];

type ReportBlock = DefaultBlock | ClientBlock;

type Variant = (typeof VARIANTS)[number];

/** The report that a template renders: `default` is the internal `report.md`, `client` is `client-report.html`. */
const VARIANTS = ['default', 'client'] as const;

const TEMPLATE_SPEC: TemplateSpec<ReportBlock, Variant> = {
  blocks: [...DEFAULT_BLOCKS, ...CLIENT_BLOCKS],
  condensable: new Set(),
  variants: VARIANTS,
  requireFullAfterCondensed: null,
  fail: (message) => new CommandError('invalid-input', message),
};

/** What every block reads. */
interface ReportData {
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

/**
 * Renders the report of the template's variant and records it in the run record: `report.md` for `default`, and
 * `client-report.html` for `client`. Refuses a template that places a block of the other variant, a client template
 * without a required block, a finding without a refutation or a disposition, report notes that `checkReportNotes`
 * refuses, a template section that the report notes do not fill, a notes section that the template does not place, and
 * a client page that would contain a finding ID. Refuses, for either variant and with `excerpts-unreviewed`, a
 * ranked finding that quotes an excerpt while the dispositions do not record the developer's review of the excerpts,
 * and, with `personal-data`, a text of a finding, its refutation, its disposition, the report notes, or a kept excerpt
 * that matches a personal-data class.
 */
export function renderReport(input: { runDir: string; templatePath: string; briefPath: string; now: Date }): {
  path: string;
  ranked: number;
  rejected: number;
  variant: Variant;
} {
  const template = readReportTemplate(TEMPLATE_SPEC, input.templatePath);
  checkTemplateBlocks(template);
  const { ranked, rejected } = rankFindings(readReview(input.runDir));
  const data: ReportData = {
    runDir: input.runDir,
    brief: readFileSync(input.briefPath, 'utf8'),
    briefPath: input.briefPath,
    briefVersion: readBriefVersion(input.briefPath),
    inputs: readInputs(input.runDir),
    notes: readJsonFile(path.join(input.runDir, 'report-notes.json'), ReportNotesSchema, 'missing-report-notes'),
    ranked,
    rejected,
    now: input.now,
  };
  checkReportNotes(data.notes, { ranked, rejected });
  checkExcerptReview(ranked);
  requireNoPersonalData(listPrintedTexts(data));
  checkSectionsPlaced(data.notes, template, input.templatePath);
  const client = template.variant === 'client';
  const report = client ? renderClientPage(template, data) : renderDefaultReport(template, data);
  const reportPath = path.join(input.runDir, client ? 'client-report.html' : 'report.md');
  writeFileSync(reportPath, report);
  writeRunRecord(input.runDir, {
    ...readRunRecord(input.runDir),
    [client ? 'clientReport' : 'report']: {
      path: reportPath,
      template: input.templatePath,
      renderedAt: input.now.toISOString(),
    },
  });
  return { path: reportPath, ranked: ranked.length, rejected: rejected.length, variant: template.variant };
}

// region | Helpers

const BLOCK_RENDERERS: Readonly<Record<DefaultBlock, (data: ReportData) => string>> = {
  header: renderHeader,
  'executive-summary': (data) => data.notes.executiveSummary,
  'research-questions': renderResearchQuestions,
  context: renderContext,
  terms: renderTerms,
  'summary-of-findings': renderSummary,
  'detailed-findings': renderDetails,
  recommendations: (data) =>
    renderList(
      data.notes.recommendations.map(
        (entry) =>
          `${entry.recommendation}${entry.findings.length === 0 ? '' : ` (rests on ${entry.findings.join(', ')})`}`,
      ),
    ),
  'limitations-and-open-questions': renderLimitations,
  'evidence-scale': (data) =>
    ['Evidence strength', 'Impact', 'Ranking']
      .map((heading) => `#### ${heading}\n\n${readBriefSection(data, heading)}`)
      .join('\n\n'),
  'other-findings': renderRejected,
  'coded-themes': (data) => renderCodedThemes(data.runDir, data.inputs),
  'question-log': (data) => renderQuestionLog(data.runDir),
};

/** Refuses to quote an excerpt before the dispositions record the developer's review of the quoted excerpts. */
function checkExcerptReview(ranked: readonly RankedFinding[]): void {
  const unreviewed = ranked.find((entry) => entry.excerpts.length > 0 && !entry.excerptsReviewed);
  if (unreviewed !== undefined) {
    throw new CommandError(
      'excerpts-unreviewed',
      `${unreviewed.finding.id} quotes an excerpt, and dispositions.json does not record the developer's review of the excerpts for a person's name`,
    );
  }
}

/** Refuses, with `invalid-input`, a section of the report notes that the template does not place. */
function checkSectionsPlaced(
  notes: ReportNotes,
  template: ReportTemplate<ReportBlock, Variant>,
  templatePath: string,
): void {
  const placed = new Set(listTemplateSections(template));
  const unplaced = Object.keys(notes.sections).filter((key) => !placed.has(key));
  if (unplaced.length > 0) {
    throw new CommandError(
      'invalid-input',
      `${templatePath} does not place the sections ${unplaced.join(', ')} of report-notes.json`,
    );
  }
}

/**
 * Refuses, with `invalid-input`, a template that places a block of the other variant, and a client template that does
 * not place every required client block.
 */
function checkTemplateBlocks(template: ReportTemplate<ReportBlock, Variant>): void {
  const placed = listTemplateBlocks(template);
  const misplaced = placed.find((block) => (findDefaultBlock(block) === undefined) !== (template.variant === 'client'));
  if (misplaced !== undefined) {
    throw new CommandError(
      'invalid-input',
      `${template.file} is a ${template.variant} template and places "${misplaced}", a block of the ${template.variant === 'client' ? 'default' : 'client'} report`,
    );
  }
  if (template.variant !== 'client') return;
  const missing = REQUIRED_CLIENT_BLOCKS.find((block) => !placed.includes(block));
  if (missing !== undefined) {
    throw new CommandError('invalid-input', `${template.file} is a client template and does not place "${missing}"`);
  }
}

/**
 * Describes what a finding cites of an answer: a figure by its name, and a table by its name with the row and the
 * column that the finding cites of it, when it cites one.
 */
function describeEvidence(item: FigureEvidence | TableEvidence): string {
  if ('figure' in item) return `${item.source} ${item.question} (${item.figure})`;
  const cell = [item.row, item.column].filter((label) => label !== undefined).join(', ');
  return `${item.source} ${item.question} (table ${item.table}${cell === '' ? '' : `: ${cell}`})`;
}

/** Returns the block when it is a block of the internal report. */
function findDefaultBlock(block: ReportBlock): DefaultBlock | undefined {
  return DEFAULT_BLOCKS.find((candidate) => candidate === block);
}

/** Lists the notes' open questions for one addressee, each with the findings that it affects. */
function listOpenQuestions(notes: ReportNotes, addressee: (typeof ADDRESSEES)[number]): string[] {
  return notes.openQuestions
    .filter((entry) => entry.addressee === addressee)
    .map((entry) => `${entry.question}${entry.findings.length === 0 ? '' : ` (affects ${entry.findings.join(', ')})`}`);
}

/**
 * Lists the texts that the report prints from the run's agents and the developer: those of each ranked finding, without
 * the excerpts that the review removed, with its refutation and its disposition, the claim and the reason of each
 * rejected finding, and the report notes.
 */
function listPrintedTexts(data: ReportData): NamedText[] {
  const ranked = data.ranked.flatMap(({ finding, refutation, disposition, claim, meaning, excerpts }) => {
    const removed = new Set(
      excerpts
        .filter((excerpt) => excerpt.removed)
        .map((excerpt) => `${excerpt.source} ${excerpt.theme} ${excerpt.conversation}`),
    );
    const kept = finding.evidence.map((item) =>
      isThemeEvidence(item)
        ? {
            ...item,
            excerpts: item.excerpts.filter(
              (excerpt) => !removed.has(`${item.source} ${item.theme} ${excerpt.conversation}`),
            ),
          }
        : item,
    );
    return [
      ...listFindingTexts({ ...finding, evidence: kept }),
      { where: `${finding.id} disposed claim`, text: claim },
      { where: `${finding.id} disposed meaning`, text: meaning },
      { where: `${finding.id} refutation argument`, text: refutation.argument },
      ...refutation.tests.map((test) => ({ where: `${finding.id} refutation of ${test.test}`, text: test.argument })),
      { where: `${finding.id} disposition reason`, text: disposition.reason },
    ];
  });
  const rejected = data.rejected.flatMap(({ finding, disposition }) => [
    { where: `${finding.id} claim`, text: finding.claim },
    { where: `${finding.id} disposition reason`, text: disposition.reason },
  ]);
  const notes = listTexts(data.notes).map(([where, text]) => ({ where: `report-notes.json ${where}`, text }));
  return [...ranked, ...rejected, ...notes];
}

/** Reads a `##` section of the brief, so that the report states the brief's own definitions. */
function readBriefSection(data: ReportData, heading: string): string {
  const section = extractSection({ text: data.brief, heading });
  if (section === null) throw new CommandError('invalid-input', `the brief does not contain a "${heading}" section`);
  return section;
}

/**
 * Renders the client page, refusing with `finding-id-in-text` a page that contains one of the run's finding IDs, which
 * a finding's claim or its metric's name can contain although the report notes do not.
 */
function renderClientPage(template: ReportTemplate<ReportBlock, Variant>, data: ReportData): string {
  const page = renderClientReport(template, data);
  const match = buildFindingIdPattern([...data.ranked, ...data.rejected])?.exec(page);
  if (match !== null && match !== undefined) {
    throw new CommandError(
      'finding-id-in-text',
      `the client report would contain the finding ID ${match[0]}; restate the claim of the finding that contains it in its disposition`,
    );
  }
  return page;
}

/** Renders each checklist item with its value and its source. */
function renderContext(data: ReportData): string {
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

/** Renders the internal report: the template's text as it is, each block from the run, and each notes section. */
function renderDefaultReport(template: ReportTemplate<ReportBlock, Variant>, data: ReportData): string {
  return renderTemplate(template, (part) => {
    if (part.kind === 'block') {
      const block = findDefaultBlock(part.block);
      if (block === undefined) throw new CommandError('invalid-input', `"${part.block}" is not a default block`);
      return BLOCK_RENDERERS[block](data);
    }
    const text = data.notes.sections[part.key];
    if (text === undefined) {
      throw new CommandError('missing-section', `report-notes.json does not fill the section "${part.key}"`);
    }
    return text;
  });
}

/**
 * Renders each ranked finding in full, with the caveat that the report notes give it. A cited theme shows its count
 * against the customer conversations, and beneath it the excerpts that the review kept.
 */
function renderDetails(data: ReportData): string {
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
function renderHeader(data: ReportData): string {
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
function renderLimitations(data: ReportData): string {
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
function renderList(items: readonly string[]): string {
  return items.length === 0 ? 'None.' : items.map((item) => `- ${item}`).join('\n');
}

/** Renders the rejected findings with the developer's reasons. */
function renderRejected(data: ReportData): string {
  return renderList(
    data.rejected.map(({ finding, disposition }) => `${finding.id}: ${finding.claim} Rejected: ${disposition.reason}`),
  );
}

/**
 * Renders each research question with its answer and the claims of the findings that support it, under a `###`
 * heading.
 */
function renderResearchQuestions(data: ReportData): string {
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
function renderSummary(data: ReportData): string {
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
function renderTerms(data: ReportData): string {
  const terms = data.notes.terms.map(
    ({ term, definition, findings }) =>
      `**${term}**: ${definition}${findings.length === 0 ? '' : ` (${findings.join(', ')})`}`,
  );
  return `### Terms of this study\n\n${renderList(terms)}\n\n### Terms of the procedure\n\n${readBriefSection(data, 'Terms')}`;
}

// endregion | Helpers

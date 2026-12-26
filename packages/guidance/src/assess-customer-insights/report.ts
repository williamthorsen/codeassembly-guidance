/** Renders the customer-insights report from the disposed findings, the run's records, and a template. */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import {
  listTemplateBlocks,
  listTemplateSections,
  readReportTemplate,
  renderTemplate,
  type ReportTemplate,
  type TemplateSpec,
} from '../lib/report-template.ts';
import { CLIENT_BLOCKS, type ClientBlock, renderClientReport, REQUIRED_CLIENT_BLOCKS } from './client-report.ts';
import { renderCodedThemes } from './coded-themes.ts';
import { isThemeEvidence } from './finding-schemas.ts';
import { listFindingTexts, type NamedText, requireNoPersonalData } from './personal-data-texts.ts';
import { renderQuestionLog } from './question-log.ts';
import { buildFindingIdPattern, checkReportNotes, listTexts } from './report-notes.ts';
import { type ReportNotes, ReportNotesSchema } from './report-notes-schemas.ts';
import {
  readBriefSection,
  renderContext,
  renderDetails,
  renderHeader,
  renderLimitations,
  renderList,
  renderRejected,
  renderResearchQuestions,
  renderSummary,
  renderTerms,
  type ReportData,
} from './report-sections.ts';
import { type RankedFinding, rankFindings, readReview } from './review.ts';
import { readBriefVersion, readInputs, readJsonFile, readRunRecord, writeRunRecord } from './run-files.ts';
import { listSecondSourceTexts } from './second-source.ts';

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

/** Returns the block when it is a block of the internal report. */
function findDefaultBlock(block: ReportBlock): DefaultBlock | undefined {
  return DEFAULT_BLOCKS.find((candidate) => candidate === block);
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
      ...listSecondSourceTexts(finding.id, refutation.secondSource),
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

// endregion | Helpers

/** Renders the customer-insights report from the disposed findings, the run's records, and a template. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { extractSection } from '../lib/markdown-sections.ts';
import { readReportTemplate, renderTemplate, type TemplateSpec } from '../lib/report-template.ts';
import { listOpenFlags } from './check-answers.ts';
import { buildCoverage, listUncovered } from './coverage.ts';
import { AggregatePlanSchema } from './dump-schemas.ts';
import { describeMetricUnit } from './metric-unit.ts';
import { checkReportNotes } from './report-notes.ts';
import { type RankedFinding, rankFindings, readReview } from './review.ts';
import {
  getFileSourceDir,
  getRoundDir,
  getSourceFormat,
  listFileSources,
  listRounds,
  listSources,
  readBriefVersion,
  readInputs,
  readJsonFile,
  readRunRecord,
  writeRunRecord,
} from './run-files.ts';
import {
  type ADDRESSEES,
  type Answers,
  AnswersSchema,
  CONTEXT_ITEMS,
  FlagsSchema,
  type Inputs,
  QuestionPlanSchema,
  type ReportNotes,
  ReportNotesSchema,
} from './schemas.ts';

export const REPORT_BLOCKS = [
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
  'question-log',
] as const;

type ReportBlock = (typeof REPORT_BLOCKS)[number];

const TEMPLATE_SPEC: TemplateSpec<ReportBlock, 'default'> = {
  blocks: REPORT_BLOCKS,
  condensable: new Set(),
  variants: ['default'],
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
 * Writes `report.md` and records it in the run record. Refuses a finding without a refutation or a disposition, report
 * notes that `checkReportNotes` refuses, and a template section that the report notes do not fill.
 */
export function renderReport(input: { runDir: string; templatePath: string; briefPath: string; now: Date }): {
  path: string;
  ranked: number;
  rejected: number;
} {
  const template = readReportTemplate(TEMPLATE_SPEC, input.templatePath);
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
  const report = renderTemplate(template, (part) => {
    if (part.kind === 'block') return BLOCK_RENDERERS[part.block](data);
    const text = data.notes.sections[part.key];
    if (text === undefined) {
      throw new CommandError('missing-section', `report-notes.json does not fill the section "${part.key}"`);
    }
    return text;
  });
  const reportPath = path.join(input.runDir, 'report.md');
  writeFileSync(reportPath, report);
  const record = readRunRecord(input.runDir);
  writeRunRecord(input.runDir, {
    ...record,
    report: { path: reportPath, template: input.templatePath, renderedAt: input.now.toISOString() },
  });
  return { path: reportPath, ranked: ranked.length, rejected: rejected.length };
}

// region | Helpers

const BLOCK_RENDERERS: Readonly<Record<ReportBlock, (data: ReportData) => string>> = {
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
  'question-log': renderQuestionLog,
};

/** Escapes the pipes of a table cell and folds its line breaks. */
function cell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll('\n', ' ');
}

/** Lists the notes' open questions for one addressee, each with the findings that it affects. */
function listOpenQuestions(notes: ReportNotes, addressee: (typeof ADDRESSEES)[number]): string[] {
  return notes.openQuestions
    .filter((entry) => entry.addressee === addressee)
    .map((entry) => `${entry.question}${entry.findings.length === 0 ? '' : ` (affects ${entry.findings.join(', ')})`}`);
}

/** Reads a `##` section of the brief, so that the report states the brief's own definitions. */
function readBriefSection(data: ReportData, heading: string): string {
  const section = extractSection({ text: data.brief, heading });
  if (section === null) throw new CommandError('invalid-input', `the brief does not contain a "${heading}" section`);
  return section;
}

/** Renders each checklist item with its value and its source. */
function renderContext(data: ReportData): string {
  const rows = CONTEXT_ITEMS.map((item) => {
    const entry = data.inputs.context[item];
    const source =
      entry.openQuestion === null
        ? entry.source
        : `open question to ${entry.openQuestion.source} (${entry.openQuestion.question})`;
    return `| \`${item}\` | ${cell(entry.value ?? 'not settled')} | ${cell(source)} |`;
  });
  return ['| Item | Value | Source |', '| --- | --- | --- |', ...rows].join('\n');
}

/** Renders each ranked finding in full, with the caveat that the report notes give it. */
function renderDetails(data: ReportData): string {
  if (data.ranked.length === 0) return 'The review did not confirm any finding.';
  return data.ranked
    .map(({ finding, claim, refutation, disposition, strength, impact }) =>
      [
        `### ${finding.id}: ${claim}`,
        '',
        ...(claim === finding.claim ? [] : [`- **Lens's claim**: ${finding.claim}`]),
        `- **Metric**: ${finding.metric.name}, counting ${describeMetricUnit(finding.metric)}, ${finding.metric.window.from} to ${finding.metric.window.to}: ${finding.metric.value}`,
        `- **Evidence**: ${finding.evidence.map((item) => `${item.source} ${item.question} (${item.figure})`).join('; ')}`,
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
 * open flags, the unsettled checklist items, and the notes' open questions by addressee.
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
  const sections = [
    ['Study limitations', data.notes.studyLimitations],
    ['Sources set aside', setAside],
    ['Lenses that did not report', unreported],
    ['Lens entries that the run could not ask or read any source about', uncovered],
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

/**
 * Renders each relay source's questions with their status and their open flags, then each file source's aggregates
 * with their status.
 */
function renderQuestionLog(data: ReportData): string {
  const rows: string[] = [];
  for (const source of listSources(data.runDir)) {
    for (const round of listRounds(data.runDir, source)) {
      const roundDir = getRoundDir(data.runDir, source, round);
      const planPath = path.join(roundDir, 'plan.json');
      if (!existsSync(planPath)) continue;
      const plan = readJsonFile(planPath, QuestionPlanSchema, 'missing-plan');
      const answersPath = path.join(roundDir, 'answers.json');
      const answers = existsSync(answersPath)
        ? readJsonFile(answersPath, AnswersSchema, 'missing-transcription').answers
        : [];
      const flagsPath = path.join(roundDir, 'flags.json');
      const flags = existsSync(flagsPath) ? readJsonFile(flagsPath, FlagsSchema, 'missing-flags').flags : [];
      for (const question of plan.questions) {
        const status = answers.find((answer) => answer.id === question.id)?.status ?? 'not transcribed';
        const open = flags
          .filter((flag) => flag.question === question.id && flag.closedBy === null)
          .map((flag) => flag.kind);
        rows.push(
          `| ${source} | ${round} | ${question.id} | ${cell(question.text)} | ${status} | ${open.length === 0 ? 'none' : open.join(', ')} |`,
        );
      }
    }
  }
  for (const source of listFileSources(data.runDir)) {
    const dir = getFileSourceDir(data.runDir, source);
    const planPath = path.join(dir, 'plan.json');
    if (!existsSync(planPath)) continue;
    const plan = readJsonFile(planPath, AggregatePlanSchema, 'missing-plan');
    const answersPath = path.join(dir, 'answers.json');
    const answers: Answers['answers'] = existsSync(answersPath)
      ? readJsonFile(answersPath, AnswersSchema, 'missing-answers').answers
      : [];
    for (const aggregate of plan.aggregates) {
      const status = answers.find((answer) => answer.id === aggregate.id)?.status ?? 'not computed';
      rows.push(`| ${source} | - | ${aggregate.id} | ${cell(aggregate.text)} | ${status} | none |`);
    }
  }
  if (rows.length === 0) return 'The run did not ask any question.';
  return [
    '| Source | Round | ID | Question | Status | Open flags |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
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
      `| ${finding.id} | ${cell(claim)} | ${describeMetricUnit(finding.metric)} | ${strength} | ${impact} | ${priority} |`,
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

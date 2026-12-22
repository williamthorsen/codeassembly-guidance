/**
 * The stage 6 report: the disposed queue resolved into final findings, with the run's scope, limitations, and coverage
 * and the report notes' judgments, rendered through a template.
 */
import { buildSensitive, type ResolvedReview, type SensitiveReportRow } from './attestation.ts';
import type { ChainRun } from './chain-status.ts';
import type { Score, Severity } from './input-schemas.ts';
import type { LensEntries } from './lens-entries.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { formatLocation, formatPrimaryLocation } from './markdown.ts';
import type { MergedItem, RecordedLimit } from './merge-schemas.ts';
import type { QueueFile, QueueRow, QueueRowType } from './queue-schemas.ts';
import type { StoredRecordOf } from './records-schemas.ts';
import { checkNotes, checkTexts } from './report-checks.ts';
import { buildFinding, type ReportFinding } from './report-finding.ts';
import type { ReportNotes } from './report-input-schemas.ts';
import { applyFindingText, buildRetestFindings, type ResolvedFinding, toReportText } from './report-retest.ts';
import {
  listTemplateBlocks,
  listTemplateSections,
  type ReportBlock,
  type ReportTemplate,
  type TemplateVariant,
} from './report-template.ts';
import type { ResolvedDisposition } from './run-record-schemas.ts';
import type { CoverageRecord, ExportRecord, Purpose, ReadingDepth, ToolRecord, ToolStatus } from './schemas.ts';

/** What `report` reads besides the queue: the run's records, the lens files, the notes, and the templates. */
export interface ReportInputs {
  queue: QueueFile;
  review: ResolvedReview;
  reports: readonly NamedLensReport[];
  coverage: CoverageRecord;
  exported: ExportRecord;
  tools: readonly ToolRecord[];
  /** Each lens file that a lens report names, by the `lens.path` that the report records. */
  lenses: ReadonlyMap<string, LensEntries>;
  notes: ReportNotes;
  template: ReportTemplate;
  /** The library template of the template's variant, from which a derived template omits `omittedBlocks`. */
  baseTemplate: ReportTemplate;
  /**
   * The run's chain, ordered from its first review to this run, or undefined for a run begun before the records. A
   * chain of two or more runs makes the report a retest's, whose head must be sealed.
   */
  chain: readonly ChainRun[] | undefined;
  /** Each limit of the review that the reviewer recorded through `add`. */
  limits: readonly RecordedLimit[];
}

/** Where a limit of the review came from: the run's report notes, or the reviewer at stage 5, from a queue row or not. */
export type LimitOrigin = { kind: 'run' } | { kind: 'reviewer'; reviewer: string; row: string | null };

/** A limit of the review as the report states it: a test not run or another limit, with its origin. */
export interface ReportLimit {
  /** The limit's ID, which a limit from the report notes does not have. */
  id: string | null;
  subject: string;
  reason: string;
  term: string | null;
  origin: LimitOrigin;
}

/** The report as `report` prints it, from which a skill can check what the rendered template contains. */
export interface ReportResult {
  commit: string;
  briefVersion: number;
  purpose: Purpose;
  deliverable: boolean;
  /** The reading depth, with the reviewer's reason when the run recorded one. */
  readingDepth: { depth: ReadingDepth; reason: string | null };
  template: { file: string; variant: TemplateVariant };
  summary: ReportNotes['summary'];
  /**
   * The final findings, by severity, then likelihood, both highest first, then ID. In a retest, the findings of the
   * chain that count as current risk: the open ones and those not retested.
   */
  findings: ReportFinding[];
  /** In a retest, the findings of the chain that are fixed, false positives, or duplicates, by ID; otherwise empty. */
  resolved: ResolvedFinding[];
  questions: ReportNotes['questions'];
  ratingRule: string | null;
  limitations: {
    tools: Array<{ name: string; status: ToolStatus; reason: string | null; term: string | null }>;
    other: ReportLimit[];
    /** Each question for the client that the reviewer recorded with a limit, by the limit's ID. */
    clientQuestions: Array<{ limit: string; subject: string; question: string }>;
  };
  scope: {
    scope: string[];
    exclude: string[];
    lenses: Array<{
      standard: string;
      edition: string;
      label: string;
      categories: string[] | null;
      passing: string[];
    }>;
    tools: Array<{ name: string; version: string | null; status: ToolStatus }>;
  };
  recommendations: ReportNotes['recommendations'];
  /** Each report-notes section, with its text, in the order in which the template places it. */
  sections: Array<{ key: string; term: string; text: string }>;
  /** The blocks of the library template of the template's variant that the rendered template does not place. */
  omittedBlocks: ReportBlock[];
  matrix: Record<MatrixCell, string[]>;
  coverage: {
    counts: { readableFiles: number; filesRead: number };
    complete: boolean;
    groups: Array<{
      id: string;
      directory: string;
      count: number;
      unreadReason: string;
      disposition: string;
      reason: string;
    }>;
  };
  /** Each sensitive-code row with the files that the reviewer read and those not yet reviewed by a person. */
  sensitive: SensitiveReportRow[];
  /** Each row that is neither a final finding, sensitive code, nor a coverage group, with its disposition. */
  others: Array<{
    id: string;
    type: QueueRowType;
    subject: string;
    /** Why a lead was dismissed, or the findings that depend on an untraced flow; null for a rejected finding. */
    detail: string | null;
    disposition: string;
    reason: string;
    reviewer: string;
  }>;
}

/** A cell of the risk matrix, as `{likelihood}x{impact}`. */
export type MatrixCell = `${Score}x${Score}`;

export const SEVERITY_RANK: Readonly<Record<Severity, number>> = { critical: 0, high: 1, medium: 2, low: 3 };

/**
 * Builds the report from the queue and its resolved dispositions and attestations, and checks the notes against it.
 * Each finding takes its lens label and entry from the source that gave the merged item its label, and its attack
 * paths and fixes from every source. A conditional finding that no open question lists, a question that names a row
 * that is not a final finding, a note on a tool that the baseline does not contain, a section that the template and
 * the notes do not both name, and a block that cites open questions in a template that does not state them are
 * `invalid-input`.
 *
 * In a retest, the findings are those of the chain rather than the queue's finding rows: Each takes its ID, status,
 * and severity from the chain, and a finding row that a follow-up cites is reported as its earlier finding wherever the
 * report names it.
 */
export function buildReport(inputs: ReportInputs): ReportResult {
  const { queue, review, reports, coverage, notes, template } = inputs;
  const dispositionOf = new Map(review.dispositions.map((disposition) => [disposition.row, disposition]));
  const attestationOf = new Map(review.attestations.map((attestation) => [attestation.row, attestation]));
  const questionsOf = indexQuestions(notes.questions);
  const absorbedOf = indexAbsorbed(queue, review.dispositions);
  const retest =
    inputs.chain === undefined || inputs.chain.length < 2
      ? undefined
      : buildRetestFindings({
          chain: inputs.chain,
          lenses: inputs.lenses,
          questionsOf,
          buildRowFinding: (rowId, id, severity) => {
            const row = queue.rows.find((candidate) => candidate.id === rowId);
            const disposition = dispositionOf.get(rowId);
            if (row?.type !== 'finding' || disposition === undefined) return;
            const absorbed = absorbedOf.get(rowId);
            const built = buildFinding(row.item, severity, disposition, reports, inputs.lenses, questionsOf, absorbed);
            return {
              finding: { ...built, id, questions: questionsOf.get(id) ?? [] },
              observedByLens: row.item.carried === undefined,
            };
          },
        });
  const findingOfRow = retest?.findingOfRow ?? new Map<string, string>();
  const citedOf = indexCitations(review.dispositions, findingOfRow);
  const findings: ReportFinding[] = retest?.findings ?? [];
  const others: ReportResult['others'] = [];
  const coverageGroups: ReportResult['coverage']['groups'] = [];
  // Leave out a consolidated finding, which the findings that absorb it report.
  const shownOf = new Map(
    review.dispositions
      .filter((disposition) => disposition.disposition !== 'consolidated')
      .map((disposition) => [disposition.row, disposition]),
  );
  for (const row of queue.rows) {
    const disposition = shownOf.get(row.id);
    if (disposition === undefined || row.type === 'sensitive-code' || row.type === 'follow-up') continue;
    if (row.type === 'finding' && (disposition.severity !== null || findingOfRow.has(row.id))) {
      if (retest === undefined && disposition.severity !== null) {
        const absorbed = absorbedOf.get(row.id);
        const built = buildFinding(
          row.item,
          disposition.severity,
          disposition,
          reports,
          inputs.lenses,
          questionsOf,
          absorbed,
        );
        const text = findRowText(inputs.chain, row.id);
        findings.push({ ...applyFindingText(built, text), text: toReportText(text) });
      }
    } else if (row.type === 'coverage') {
      const { id, directory, files, reason: unreadReason } = row;
      const { disposition: value, reason } = disposition;
      coverageGroups.push({ id, directory, count: files.length, unreadReason, disposition: value, reason });
    } else {
      const { disposition: value, reason, reviewer } = disposition;
      const subject = describeRow(row);
      others.push({
        id: row.id,
        type: row.type,
        subject,
        detail: describeDetail(row, citedOf),
        disposition: value,
        reason,
        reviewer,
      });
    }
  }
  findings.sort(compareFindings);
  checkTexts(findings, queue.briefVersion);
  checkNotes(notes, findings, inputs.tools, template);
  const blocks = new Set(listTemplateBlocks(template));
  const sectionOf = new Map(notes.sections.map((section) => [section.key, section]));
  return {
    commit: queue.commit,
    briefVersion: queue.briefVersion,
    purpose: queue.purpose,
    deliverable: queue.purpose === 'review',
    readingDepth: queue.readingDepth ?? { depth: 'full', reason: null },
    template: { file: template.file, variant: template.variant },
    summary: notes.summary,
    findings,
    resolved: retest?.resolved ?? [],
    questions: notes.questions.toSorted((a, b) => compare(a.id, b.id)),
    ratingRule: notes.ratingRule,
    limitations: {
      tools: buildToolLimitations(inputs.tools, notes),
      other: buildOtherLimitations(notes, inputs.limits),
      clientQuestions: inputs.limits.flatMap(({ id, subject, question }) =>
        question === undefined ? [] : { limit: id, subject, question },
      ),
    },
    scope: {
      scope: inputs.exported.scope,
      exclude: inputs.exported.exclude,
      lenses: listLenses(reports),
      tools: inputs.tools.map(({ name, version, status }) => ({ name, version, status })),
    },
    recommendations: notes.recommendations,
    sections: listTemplateSections(template).flatMap((key) => {
      const section = sectionOf.get(key);
      return section === undefined ? [] : [section];
    }),
    omittedBlocks: listTemplateBlocks(inputs.baseTemplate).filter((block) => !blocks.has(block)),
    matrix: buildMatrix(findings),
    sensitive: buildSensitive(queue, attestationOf),
    coverage: { counts: coverage.counts, complete: coverage.complete, groups: coverageGroups },
    others,
  };
}

// region | Helpers

/** Places each finding's ID in the cell of its likelihood and impact. */
function buildMatrix(findings: readonly ReportFinding[]): Record<MatrixCell, string[]> {
  const matrix: Record<MatrixCell, string[]> = {
    '1x1': [],
    '1x2': [],
    '1x3': [],
    '2x1': [],
    '2x2': [],
    '2x3': [],
    '3x1': [],
    '3x2': [],
    '3x3': [],
  };
  for (const finding of findings) matrix[`${finding.likelihood}x${finding.impact}`].push(finding.id);
  return matrix;
}

/** Lists the report notes' limits, from the run, then each limit that the reviewer recorded, from the reviewer. */
function buildOtherLimitations(notes: ReportNotes, limits: readonly RecordedLimit[]): ReportLimit[] {
  return [
    ...notes.limitations.other.map((limit): ReportLimit => ({ id: null, ...limit, origin: { kind: 'run' } })),
    ...limits.map(({ id, subject, reason, reviewer, row }): ReportLimit => ({
      id,
      subject,
      reason,
      term: null,
      origin: { kind: 'reviewer', reviewer, row: row ?? null },
    })),
  ];
}

/** Lists each baseline tool that did not run, with the notes' reason when it sets one, and the term. */
function buildToolLimitations(tools: readonly ToolRecord[], notes: ReportNotes): ReportResult['limitations']['tools'] {
  const noteOf = new Map(notes.limitations.tools.map((note) => [note.name, note]));
  return tools
    .filter(({ status }) => status !== 'ran')
    .map(({ name, status, reason }) => {
      const note = noteOf.get(name);
      return { name, status, reason: note?.reason ?? reason, term: note?.term ?? null };
    });
}

/** Compares two strings by JavaScript's default string order. */
function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Orders findings by severity, then likelihood, both highest first, then ID. */
function compareFindings(a: ReportFinding, b: ReportFinding): number {
  return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.likelihood - a.likelihood || compare(a.id, b.id);
}

/**
 * Returns why a lead was dismissed, or the findings that depend on an untraced flow, each named as the earlier finding
 * that its row reports when `findingOfRow` has one.
 */
function describeDetail(row: QueueRow, citedOf: ReadonlyMap<string, readonly string[]>): string | null {
  if (row.type === 'dismissed-lead') return row.reason;
  if (row.type === 'untraced-flow') {
    const cited = row.flow.items.flatMap((item) => citedOf.get(item) ?? [item]);
    return [...new Set(cited)].join(', ') || null;
  }
  return null;
}

/** Describes what a row that is not a final finding concerns, in a few words for the report's table. */
function describeRow(row: QueueRow): string {
  switch (row.type) {
    case 'finding':
      return `${row.item.label} at ${formatPrimaryLocation(row.item)}`;
    case 'follow-up':
      return `${row.evidence.label} at ${formatPrimaryLocation(row.evidence)}`;
    case 'dismissed-lead':
      return `${row.tool} ${row.rule} at ${formatLocation(row.file, row.startLine)}`;
    case 'untraced-flow':
      return `${formatLocation(row.flow.file, row.flow.line)}: ${row.flow.description}`;
    case 'sensitive-code':
      return row.path;
    case 'coverage':
      return row.directory;
  }
}

/** Returns the finding text in force on the observation `O{nn}` of a first review's finding row `M{nn}`, or null. */
function findRowText(chain: ReportInputs['chain'], row: string): StoredRecordOf<'finding-text'> | null {
  return chain?.at(-1)?.index.texts.get(`O${row.slice(1)}`) ?? null;
}

/** Maps each absorbing finding row to the items consolidated into it, in queue order. */
function indexAbsorbed(queue: QueueFile, dispositions: readonly ResolvedDisposition[]): Map<string, MergedItem[]> {
  const intoOf = new Map(dispositions.map(({ row, into }) => [row, into ?? []]));
  const absorbed = new Map<string, MergedItem[]>();
  for (const row of queue.rows) {
    if (row.type !== 'finding') continue;
    const targets = intoOf.get(row.id) ?? [];
    for (const target of targets) absorbed.set(target, [...(absorbed.get(target) ?? []), row.item]);
  }
  return absorbed;
}

/**
 * Maps each finding row to the IDs under which the report names it: a consolidated row as each row that absorbs it,
 * and in a retest a row that a follow-up cites as its earlier finding.
 */
function indexCitations(
  dispositions: readonly ResolvedDisposition[],
  findingOfRow: ReadonlyMap<string, string>,
): Map<string, string[]> {
  const citedOf = new Map(findingOfRow.entries().map(([row, finding]) => [row, [finding]]));
  for (const { row, into } of dispositions) {
    if (into !== undefined)
      citedOf.set(
        row,
        into.map((target) => findingOfRow.get(target) ?? target),
      );
  }
  return citedOf;
}

/** Maps each finding ID to the IDs of the questions that list it, in question order. */
function indexQuestions(questions: ReportNotes['questions']): Map<string, string[]> {
  const index = new Map<string, string[]>();
  const ordered = questions.toSorted((a, b) => compare(a.id, b.id));
  for (const question of ordered) {
    for (const id of question.findings) index.set(id, [...(index.get(id) ?? []), question.id]);
  }
  return index;
}

/** Lists each lens that the reports read, once per category limit, in the reports' order. */
function listLenses(reports: readonly NamedLensReport[]): ReportResult['scope']['lenses'] {
  const lenses = new Map<string, ReportResult['scope']['lenses'][number]>();
  for (const { report } of reports) {
    const { standard, edition, label } = report.lens;
    const key = JSON.stringify([report.lens.path, report.categories, report.passing]);
    if (!lenses.has(key))
      lenses.set(key, { standard, edition, label, categories: report.categories, passing: report.passing });
  }
  return lenses.values().toArray();
}

// endregion | Helpers

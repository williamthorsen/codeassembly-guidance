/**
 * The stage 6 report: the disposed queue resolved into final findings, with the run's scope, limitations, and coverage
 * and the report notes' judgments, rendered through a template.
 */
import { buildSensitive, resolveAttestations, type ResolvedReview, type SensitiveReportRow } from './attestation.ts';
import type { ChainRun, FindingText } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { resolveItemSources, resolveLensEntry } from './finding-evidence.ts';
import { type Location, type Score, type Severity, severityOf } from './input-schemas.ts';
import type { LensEntries } from './lens-entries.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { findHeadlineSeverity, joinLocations, listLocations } from './locations.ts';
import { formatLocation, formatPrimaryLocation } from './markdown.ts';
import type { MergedItem } from './merge-schemas.ts';
import { checkEntries } from './queue.ts';
import type { QueueEntry } from './queue-input-schemas.ts';
import type { QueueFile, QueueRow, QueueRowType, ScoredSeverity } from './queue-schemas.ts';
import type { StoredRecordOf } from './records-schemas.ts';
import { renderBlock } from './report-blocks.ts';
import type { Dispositions, ReportNotes } from './report-input-schemas.ts';
import {
  applyFindingText,
  buildRetestFindings,
  type FindingFollowUp,
  type ResolvedFinding,
  toReportText,
} from './report-retest.ts';
import {
  listTemplateBlocks,
  listTemplateSections,
  renderTemplate,
  type ReportBlock,
  type ReportTemplate,
  type TemplateVariant,
} from './report-template.ts';
import type { ResolvedDisposition } from './run-record-schemas.ts';
import {
  type CoverageRecord,
  type ExportRecord,
  FINDING_TEXT_BRIEF_VERSION,
  type Purpose,
  type ReadingDepth,
  type ToolRecord,
  type ToolStatus,
} from './schemas.ts';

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
    other: ReportNotes['limitations']['other'];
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

/** A confirmed or changed finding, with its resolved severity, its entry, and each source's attack path and fix. */
export interface ReportFinding {
  id: string;
  label: string;
  entry: string;
  entryName: string;
  severity: Severity;
  likelihood: Score;
  impact: Score;
  condition: string | null;
  file: string;
  startLine: number;
  endLine: number | null;
  /** Every location of the flaw, the primary location first, each with the lens findings that report it there. */
  locations: Location[];
  flaw: string;
  disposition: 'changed' | 'confirmed';
  sources: Array<{ reference: string; attackPath: string; fix: string }>;
  closedTraces: string[];
  /** The standard's sources, then the entry's CWE IDs. */
  references: string[];
  /** The IDs of the open questions on which the finding's severity depends. */
  questions: string[];
  /** In a retest, the finding's status and history; null in a first review. */
  followUp: FindingFollowUp | null;
  /** The client-facing text that the reviewer approved, which the report shows in place of the lens wording. */
  text: ReportText | null;
}

/** A finding's client-facing text, as the reviewer approved it. */
export type ReportText = Pick<FindingText, 'attackPath' | 'description' | 'fix' | 'title'>;

/** A cell of the risk matrix, as `{likelihood}x{impact}`. */
export type MatrixCell = `${Score}x${Score}`;

/** The blocks that cite open questions by ID, which `limitations` states. */
const QUESTION_CITING_BLOCKS: readonly ReportBlock[] = ['summary-of-findings', 'detailed-findings'];

const SEVERITY_RANK: Readonly<Record<Severity, number>> = { critical: 0, high: 1, medium: 2, low: 3 };

/**
 * Builds a report finding from a merged item, its disposition, its sources, and its lens entry, with the locations of
 * each item consolidated into it after its own. A carried item, which has no lens sources, takes its lens entry, attack
 * path, and fix from the evidence that `match` stored on it, as one source named by its earlier finding.
 */
export function buildFinding(
  item: Extract<QueueRow, { type: 'finding' }>['item'],
  severity: ScoredSeverity,
  disposition: ResolvedDisposition,
  reports: readonly NamedLensReport[],
  lenses: ReadonlyMap<string, LensEntries>,
  questionsOf: ReadonlyMap<string, string[]>,
  absorbed: readonly MergedItem[] = [],
): ReportFinding {
  const evidence =
    item.carried === undefined ? resolveLensEvidence(item, reports, lenses) : resolveCarried(item.carried, lenses);
  const { label, entry, name, references, sources } = evidence;
  return {
    id: item.id,
    label,
    entry,
    entryName: name,
    severity: severity.severity,
    likelihood: severity.likelihood,
    impact: severity.impact,
    condition: severity.condition,
    file: item.file,
    startLine: item.startLine,
    endLine: item.endLine,
    locations: joinLocations(
      listLocations(item),
      absorbed.map((other) => listLocations(other)),
    ),
    flaw: item.flaw,
    disposition: disposition.disposition === 'changed' ? 'changed' : 'confirmed',
    sources,
    closedTraces: (item.closedFlows ?? []).map(({ outcome }) => outcome),
    references,
    questions: questionsOf.get(item.id) ?? [],
    followUp: null,
    text: null,
  };
}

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
    limitations: { tools: buildToolLimitations(inputs.tools, notes), other: notes.limitations.other },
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

/**
 * Returns the likelihood and impact definitions of a brief's `## Severity scale` section: the `**Likelihood**:` and
 * `**Impact**:` lines, each with the bullet list after it, verbatim. A brief without the section, or a section without
 * either label or its list, is `invalid-input`.
 */
export function readSeverityDefinitions(brief: string, file: string): string {
  const start = brief.search(/^## Severity scale$/m);
  if (start === -1) throw new CommandError('invalid-input', `${file} has no "## Severity scale" section`);
  const rest = brief.slice(start + '## Severity scale'.length);
  const end = rest.search(/^## /m);
  const lines = (end === -1 ? rest : rest.slice(0, end)).split('\n');
  return ['Likelihood', 'Impact']
    .map((label) => {
      const at = lines.indexOf(`**${label}**:`);
      if (at === -1) throw new CommandError('invalid-input', `${file}: the severity scale has no **${label}**: line`);
      const following = lines.slice(at + 1);
      const first = following.findIndex((line) => line.trim() !== '');
      const items = first === -1 ? [] : following.slice(first);
      const stop = items.findIndex((line) => !line.startsWith('- '));
      const list = stop === -1 ? items : items.slice(0, stop);
      if (list.length === 0) {
        throw new CommandError('invalid-input', `${file}: the severity scale has no list after **${label}**:`);
      }
      return `**${label}**:\n\n${list.join('\n')}`;
    })
    .join('\n\n');
}

/** Renders the report through its template. */
export function renderReport(report: ReportResult, template: ReportTemplate, severityDefinitions: string): string {
  return renderTemplate(template, (part) => {
    if (part.kind === 'section') {
      const section = report.sections.find(({ key }) => key === part.key);
      if (section === undefined) throw new Error(`the report has no section ${part.key}`);
      return section.text;
    }
    return renderBlock(part.block, part.condensed, { report, severityDefinitions });
  });
}

/**
 * Resolves the reviewer's dispositions and attestations against the queue. An entry for an unknown row or of the wrong
 * kind, and an attestation that names neither a sensitive-code row nor a file of one, are `invalid-input`; a row other
 * than a sensitive-code row without an entry is `undisposed-items`, listing the rows. A sensitive file that no
 * attestation names is unread. An entry from an earlier helper for a sensitive-code row attests all of its files when
 * `confirmed`, and none when `rejected`. A consolidated finding takes no severity, and each finding that absorbs it
 * takes its headline lens severity when that severity's level is above the absorber's own.
 */
export function resolveDispositions(queue: QueueFile, dispositions: Dispositions): ResolvedReview {
  checkEntries(dispositions.items, queue.rows, 'dispositions.json');
  const entryOf = new Map(dispositions.items.map((entry) => [entry.row, entry]));
  const undisposed = queue.rows
    .filter((row) => row.type !== 'sensitive-code' && row.type !== 'follow-up' && !entryOf.has(row.id))
    .map((row) => row.id);
  if (undisposed.length > 0) {
    throw new CommandError('undisposed-items', `${undisposed.length} queue rows lack a disposition`, {
      rows: undisposed,
    });
  }
  const resolved: ResolvedDisposition[] = [];
  for (const row of queue.rows) {
    const entry = entryOf.get(row.id);
    if (entry === undefined || row.type === 'sensitive-code' || row.type === 'follow-up') continue;
    resolved.push({
      row: row.id,
      type: row.type,
      disposition: entry.disposition,
      severity: resolveSeverity(row, entry),
      ...(entry.into !== undefined && { into: entry.into }),
      reason: entry.reason,
      reviewer: entry.reviewer ?? dispositions.reviewer,
      acceptedRecommendation: row.recommendation === null ? null : isSameEntry(entry, row.recommendation),
    });
  }
  return {
    dispositions: raiseAbsorbers(queue, resolved),
    attestations: resolveAttestations(queue, dispositions, entryOf),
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

/** Refuses notes that do not match the run's findings and tools or the template's sections, naming what differs. */
function checkNotes(
  notes: ReportNotes,
  findings: readonly ReportFinding[],
  tools: readonly ToolRecord[],
  template: ReportTemplate,
): void {
  const unlisted = findings.filter(({ condition, questions }) => condition !== null && questions.length === 0);
  if (unlisted.length > 0) {
    const ids = unlisted.map(({ id }) => id).join(', ');
    throw new CommandError('invalid-input', `no open question lists the conditional findings ${ids}`);
  }
  const finalIds = new Set(findings.map(({ id }) => id));
  const unknown = new Set(notes.questions.flatMap((question) => question.findings))
    .difference(finalIds)
    .values()
    .toArray();
  if (unknown.length > 0) {
    throw new CommandError(
      'invalid-input',
      `the open questions name rows that are not final findings: ${unknown.join(', ')}`,
    );
  }
  const toolNames = new Set(tools.map(({ name }) => name));
  const unknownTools = notes.limitations.tools.map(({ name }) => name).filter((name) => !toolNames.has(name));
  if (unknownTools.length > 0) {
    throw new CommandError('invalid-input', `the baseline does not contain the tools ${unknownTools.join(', ')}`);
  }
  const directives = listTemplateSections(template);
  const keys = new Set(notes.sections.map(({ key }) => key));
  const unfilled = directives.filter((key) => !keys.has(key));
  if (unfilled.length > 0) {
    throw new CommandError('invalid-input', `the report notes have no section ${unfilled.join(', ')}`);
  }
  const unplaced = notes.sections.map(({ key }) => key).filter((key) => !directives.includes(key));
  if (unplaced.length > 0) {
    throw new CommandError('invalid-input', `${template.file} does not place the sections ${unplaced.join(', ')}`);
  }
  const blocks = listTemplateBlocks(template);
  const citing = QUESTION_CITING_BLOCKS.filter((block) => blocks.includes(block));
  if (notes.questions.length > 0 && citing.length > 0 && !blocks.includes('limitations')) {
    throw new CommandError(
      'invalid-input',
      `${template.file} places "${citing.join('", "')}", which cites open questions, without "limitations", which states them`,
    );
  }
}

/**
 * Refuses, in a run begun under the brief that introduced finding texts, a final finding without the reviewer's
 * approved text, as the seal does. A finding not retested keeps the text of an earlier run, which a run begun under an
 * earlier brief did not record, so it shows its lens wording without one.
 */
function checkTexts(findings: readonly ReportFinding[], briefVersion: number): void {
  if (briefVersion < FINDING_TEXT_BRIEF_VERSION) return;
  const untexted = findings
    .filter(({ text, followUp }) => text === null && followUp?.status !== 'not-retested')
    .map(({ id }) => id);
  if (untexted.length > 0) {
    throw new CommandError(
      'missing-finding-texts',
      `findings without an approved finding text: ${untexted.join(', ')}`,
      {
        findings: untexted,
      },
    );
  }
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

/** Returns whether a recommendation and a disposition agree, with the same changed severity or consolidated rows. */
function isSameEntry(entry: QueueEntry, recommendation: Omit<QueueEntry, 'row'>): boolean {
  if (entry.disposition !== recommendation.disposition) return false;
  if (entry.disposition === 'consolidated') {
    return (entry.into ?? []).toSorted().join(',') === (recommendation.into ?? []).toSorted().join(',');
  }
  if (entry.disposition !== 'changed') return true;
  return (
    entry.likelihood === recommendation.likelihood &&
    entry.impact === recommendation.impact &&
    (entry.condition ?? null) === (recommendation.condition ?? null)
  );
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

/** A report finding's lens label and entry, its references, and the attack path and fix of each of its sources. */
interface FindingEvidence {
  label: string;
  entry: string;
  name: string;
  references: string[];
  sources: ReportFinding['sources'];
}

/**
 * Raises each absorbing finding's severity to the headline lens severity of the findings consolidated into it, when the
 * highest of those is at a level above the absorber's own.
 */
function raiseAbsorbers(queue: QueueFile, resolved: readonly ResolvedDisposition[]): ResolvedDisposition[] {
  const rowOf = new Map(queue.rows.map((row) => [row.id, row]));
  const absorbedBy = new Map<string, ScoredSeverity[]>();
  for (const disposition of resolved) {
    const row = rowOf.get(disposition.row);
    if (disposition.disposition !== 'consolidated' || row?.type !== 'finding') continue;
    const headline = readHeadlineSeverity(row.item);
    if (headline === null) continue;
    const targets = disposition.into ?? [];
    for (const target of targets) absorbedBy.set(target, [...(absorbedBy.get(target) ?? []), headline]);
  }
  return resolved.map((disposition) => {
    const highest = findHeadlineSeverity(absorbedBy.get(disposition.row) ?? []);
    const own = disposition.severity;
    if (highest === undefined || own === null) return disposition;
    return SEVERITY_RANK[highest.severity] < SEVERITY_RANK[own.severity]
      ? { ...disposition, severity: highest }
      : disposition;
  });
}

/** Returns a merged item's headline lens severity, or null when it has none. */
function readHeadlineSeverity(item: MergedItem): ScoredSeverity | null {
  const headline = findHeadlineSeverity(item.severities);
  if (headline === undefined) return null;
  const { likelihood, impact, severity, condition } = headline;
  return { likelihood, impact, severity, condition };
}

/** Resolves a carried item's evidence from the lens entry that `match` stored on it. */
function resolveCarried(
  carried: NonNullable<MergedItem['carried']>,
  lenses: ReadonlyMap<string, LensEntries>,
): FindingEvidence {
  const lens = lenses.get(carried.lens);
  if (lens === undefined) throw new Error(`the lens ${carried.lens} was not read`);
  const lensEntry = lens.entries.get(carried.entry);
  if (lensEntry === undefined) {
    throw new CommandError('invalid-input', `the lens ${carried.lens} has no entry ${carried.entry}`);
  }
  return {
    label: lens.label,
    entry: carried.entry,
    name: lensEntry.name,
    references: [...lens.sources, ...lensEntry.cwes],
    sources: [{ reference: carried.finding, attackPath: carried.attackPath, fix: carried.fix }],
  };
}

/** Resolves a lens item's evidence from its label source and its sources. */
function resolveLensEvidence(
  item: MergedItem,
  reports: readonly NamedLensReport[],
  lenses: ReadonlyMap<string, LensEntries>,
): FindingEvidence {
  const { sources, labelSource } = resolveItemSources(item.id, item.sources, reports);
  const { entry, name, references } = resolveLensEntry(labelSource, lenses);
  return {
    label: labelSource.report.lens.label,
    entry,
    name,
    references,
    sources: sources.map(({ reference, finding }) => ({ reference, attackPath: finding.attackPath, fix: finding.fix })),
  };
}

/** Returns a finding row's final severity: its headline lens severity when confirmed, the new one when changed. */
function resolveSeverity(row: QueueRow, entry: QueueEntry): ScoredSeverity | null {
  if (row.type !== 'finding' || entry.disposition === 'rejected' || entry.disposition === 'consolidated') return null;
  if (entry.disposition === 'confirmed') return readHeadlineSeverity(row.item);
  const { likelihood, impact } = entry;
  if (likelihood === undefined || impact === undefined) return null;
  return { likelihood, impact, severity: severityOf(likelihood, impact), condition: entry.condition ?? null };
}

// endregion | Helpers

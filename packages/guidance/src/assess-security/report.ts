/** The stage 6 report: the disposed queue resolved into final findings, a risk matrix, coverage, and the other rows. */
import { CommandError } from './command-error.ts';
import {
  type Dispositions,
  type LensFinding,
  type LensReport,
  type QueueEntry,
  type Score,
  type Severity,
  severityOf,
} from './input-schemas.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { formatLocation, formatSeverity, renderTable } from './markdown.ts';
import { checkEntries } from './queue.ts';
import type {
  Attestation,
  CoverageRecord,
  Purpose,
  QueueFile,
  QueueRow,
  QueueRowType,
  ReadingDepth,
  ResolvedDisposition,
  ScoredSeverity,
} from './schemas.ts';

/** The report as `report` prints it, from which a skill can render an engagement's own deliverable format. */
export interface ReportResult {
  commit: string;
  briefVersion: number;
  purpose: Purpose;
  deliverable: boolean;
  /** The reading depth, with the reviewer's reason when the run recorded one. */
  readingDepth: { depth: ReadingDepth; reason: string | null };
  findings: Array<{ label: string; items: ReportFinding[] }>;
  matrix: Record<MatrixCell, string[]>;
  coverage: {
    counts: { readableFiles: number; filesRead: number };
    complete: boolean;
    groups: Array<{ id: string; directory: string; count: number; disposition: string; reason: string }>;
  };
  /** Each sensitive-code row with the files that the reviewer read and those not yet reviewed by a person. */
  sensitive: Array<{ id: string; path: string; filesRead: string[]; filesNotRead: string[]; reviewer: string }>;
  others: Array<{
    id: string;
    type: QueueRowType;
    subject: string;
    disposition: string;
    reason: string;
    reviewer: string;
  }>;
}

/** A confirmed or changed finding, with its resolved severity and each source's attack path and fix. */
export interface ReportFinding {
  id: string;
  entry: string;
  severity: Severity;
  likelihood: Score;
  impact: Score;
  condition: string | null;
  file: string;
  startLine: number;
  endLine: number | null;
  flaw: string;
  disposition: 'changed' | 'confirmed';
  sources: Array<{ reference: string; attackPath: string; fix: string }>;
  closedTraces: string[];
}

/** A cell of the risk matrix, as `{likelihood}x{impact}`. */
export type MatrixCell = `${Score}x${Score}`;

const SCORES: readonly Score[] = [1, 2, 3];
const SCORE_NAMES: Readonly<Record<Score, string>> = { 1: 'Low', 2: 'Medium', 3: 'High' };

/**
 * Builds the report from the queue and its resolved dispositions and attestations. Each finding takes its lens label
 * and entry from the source that gave the merged item its label, and its attack paths and fixes from every source.
 */
export function buildReport(
  queue: QueueFile,
  { dispositions: resolved, attestations }: ResolvedReview,
  reports: readonly NamedLensReport[],
  coverage: CoverageRecord,
): ReportResult {
  const dispositionOf = new Map(resolved.map((disposition) => [disposition.row, disposition]));
  const attestationOf = new Map(attestations.map((attestation) => [attestation.row, attestation]));
  const groups = new Map<string, { supplementary: boolean; items: ReportFinding[] }>();
  const others: ReportResult['others'] = [];
  const coverageGroups: ReportResult['coverage']['groups'] = [];
  for (const row of queue.rows) {
    const disposition = dispositionOf.get(row.id);
    if (disposition === undefined || row.type === 'sensitive-code') continue;
    if (row.type === 'finding' && disposition.severity !== null) {
      const { severity } = disposition;
      const sources = row.item.sources.map((reference) => findSource(reference, reports));
      const labelSource = sources.find(({ report }) => !isSupplementary(report)) ?? sources[0];
      if (labelSource === undefined) throw new Error(`${row.id} has no source`);
      const label = labelSource.report.lens.label;
      const group = groups.get(label) ?? { supplementary: isSupplementary(labelSource.report), items: [] };
      group.items.push(buildFinding(row.item, severity, disposition, labelSource.finding.entry, sources));
      groups.set(label, group);
    } else if (row.type === 'coverage') {
      const { id, directory, files } = row;
      const { disposition: value, reason } = disposition;
      coverageGroups.push({ id, directory, count: files.length, disposition: value, reason });
    } else {
      const { disposition: value, reason, reviewer } = disposition;
      others.push({ id: row.id, type: row.type, subject: describeRow(row), disposition: value, reason, reviewer });
    }
  }
  const findings = Array.from(groups)
    .toSorted(([a, first], [b, second]) => Number(first.supplementary) - Number(second.supplementary) || compare(a, b))
    .map(([label, { items }]) => ({
      label,
      items: items.toSorted((a, b) => compare(a.entry, b.entry) || compare(a.id, b.id)),
    }));
  return {
    commit: queue.commit,
    briefVersion: queue.briefVersion,
    purpose: queue.purpose,
    deliverable: queue.purpose === 'review',
    readingDepth: queue.readingDepth ?? { depth: 'full', reason: null },
    findings,
    matrix: buildMatrix(findings.flatMap(({ items }) => items)),
    sensitive: buildSensitive(queue, attestationOf),
    coverage: {
      counts: coverage.counts,
      complete: coverage.complete,
      groups: coverageGroups,
    },
    others,
  };
}

/** Renders the report as Markdown, under the brief's stage 6 headings in the brief's order. */
export function renderReport(report: ReportResult): string {
  const { depth, reason } = report.readingDepth;
  const atDepth =
    depth === 'risk-based' ? `, at a risk-based reading depth: ${endSentence(reason ?? 'not recorded')}` : '.';
  const purpose = report.deliverable
    ? `for a review${atDepth}`
    : `for a rehearsal${atDepth} It records data about the procedure and is not deliverable.`;
  const header = `This report covers commit \`${report.commit}\` under version ${report.briefVersion} of the security-review brief, ${purpose}`;
  const findings =
    report.findings.length === 0
      ? 'None.'
      : report.findings
          .map(({ label, items }) => {
            const hasClosures = items.some(({ closedTraces }) => closedTraces.length > 0);
            return `### ${label}\n\n${renderTable(
              ['Item', 'Entry', 'Severity', 'Location', ...(hasClosures ? ['Traces closed in review'] : [])],
              items.map((item) => [
                item.id,
                item.entry,
                formatSeverity(item),
                formatLocation(item.file, item.startLine, item.endLine),
                ...(hasClosures ? [item.closedTraces.join('; ') || '—'] : []),
              ]),
            )}`;
          })
          .join('\n\n');
  const matrix = renderTable(
    [String.raw`Likelihood \ Impact`, ...SCORES.map((impact) => `${SCORE_NAMES[impact]} (${impact})`)],
    SCORES.toReversed().map((likelihood) => [
      `**${SCORE_NAMES[likelihood]} (${likelihood})**`,
      ...SCORES.map((impact) => report.matrix[`${likelihood}x${impact}`].join(', ')),
    ]),
  );
  const { counts, complete, groups } = report.coverage;
  const coverageLine = `${counts.filesRead} of ${counts.readableFiles} readable files read; coverage is ${complete ? 'complete' : 'incomplete'}.`;
  const coverage =
    groups.length === 0
      ? coverageLine
      : `${coverageLine}\n\n${renderTable(
          ['Row', 'Directory', 'Unread files', 'Disposition', 'Reason'],
          groups.map((group) => [group.id, group.directory, String(group.count), group.disposition, group.reason]),
        )}`;
  const sensitive =
    report.sensitive.length === 0
      ? 'None.'
      : renderTable(
          ['Row', 'Path', 'Read by the reviewer', 'Not yet reviewed by a person'],
          report.sensitive.map((row) => [row.id, row.path, formatFilesRead(row), row.filesNotRead.join(', ') || '—']),
        );
  const others =
    report.others.length === 0
      ? 'None.'
      : renderTable(
          ['Row', 'Type', 'Subject', 'Disposition', 'Reason', 'Reviewer'],
          report.others.map((row) => [row.id, row.type, row.subject, row.disposition, row.reason, row.reviewer]),
        );
  return [
    '# Security review report',
    header,
    '## Findings, by label',
    findings,
    '## Risk matrix',
    matrix,
    '## Coverage',
    coverage,
    '## Sensitive code, as read',
    sensitive,
    '## Other queue items, as disposed',
    others,
  ]
    .join('\n\n')
    .concat('\n');
}

/** The reviewer's dispositions and sensitive-code attestations, resolved against the queue. */
export interface ResolvedReview {
  dispositions: ResolvedDisposition[];
  attestations: Attestation[];
}

/**
 * Resolves the reviewer's dispositions and attestations against the queue. An entry for an unknown row or of the wrong
 * kind, and an attestation that names neither a sensitive-code row nor a file of one, are `invalid-input`; a row other
 * than a sensitive-code row without an entry is `undisposed-items`, listing the rows. A sensitive file that no
 * attestation names is unread. An entry from an earlier helper for a sensitive-code row attests all of its files when
 * `confirmed`, and none when `rejected`.
 */
export function resolveDispositions(queue: QueueFile, dispositions: Dispositions): ResolvedReview {
  checkEntries(dispositions.items, queue.rows, 'dispositions.json');
  const entryOf = new Map(dispositions.items.map((entry) => [entry.row, entry]));
  const undisposed = queue.rows
    .filter((row) => row.type !== 'sensitive-code' && !entryOf.has(row.id))
    .map((row) => row.id);
  if (undisposed.length > 0) {
    throw new CommandError('undisposed-items', `${undisposed.length} queue rows lack a disposition`, {
      rows: undisposed,
    });
  }
  const resolved: ResolvedDisposition[] = [];
  for (const row of queue.rows) {
    const entry = entryOf.get(row.id);
    if (entry === undefined || row.type === 'sensitive-code') continue;
    resolved.push({
      row: row.id,
      type: row.type,
      disposition: entry.disposition,
      severity: resolveSeverity(row, entry),
      reason: entry.reason,
      reviewer: entry.reviewer ?? dispositions.reviewer,
      acceptedRecommendation: row.recommendation === null ? null : isSameEntry(entry, row.recommendation),
    });
  }
  return { dispositions: resolved, attestations: resolveAttestations(queue, dispositions, entryOf) };
}

// region | Helpers

/** Builds a report finding from a merged item, its disposition, and its sources. */
function buildFinding(
  item: Extract<QueueRow, { type: 'finding' }>['item'],
  severity: ScoredSeverity,
  disposition: ResolvedDisposition,
  entry: string,
  sources: ReadonlyArray<{ reference: string; finding: LensFinding }>,
): ReportFinding {
  return {
    id: item.id,
    entry,
    severity: severity.severity,
    likelihood: severity.likelihood,
    impact: severity.impact,
    condition: severity.condition,
    file: item.file,
    startLine: item.startLine,
    endLine: item.endLine,
    flaw: item.flaw,
    disposition: disposition.disposition === 'changed' ? 'changed' : 'confirmed',
    sources: sources.map(({ reference, finding }) => ({ reference, attackPath: finding.attackPath, fix: finding.fix })),
    closedTraces: (item.closedFlows ?? []).map(({ outcome }) => outcome),
  };
}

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

/** Lists each attested sensitive-code row with the files that the reviewer read and those not yet reviewed. */
function buildSensitive(queue: QueueFile, attestationOf: ReadonlyMap<string, Attestation>): ReportResult['sensitive'] {
  const sensitive: ReportResult['sensitive'] = [];
  for (const row of queue.rows) {
    const attestation = attestationOf.get(row.id);
    if (row.type !== 'sensitive-code' || attestation === undefined) continue;
    const read = new Set(attestation.filesRead);
    const filesNotRead = row.files.filter((file) => !read.has(file));
    sensitive.push({
      id: row.id,
      path: row.path,
      filesRead: attestation.filesRead,
      filesNotRead,
      reviewer: attestation.reviewer,
    });
  }
  return sensitive;
}

/** Compares two strings by JavaScript's default string order. */
function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Describes what a row that is not a final finding concerns, in a few words for the report's table. */
function describeRow(row: QueueRow): string {
  switch (row.type) {
    case 'finding':
      return `${row.item.label} at ${formatLocation(row.item.file, row.item.startLine, row.item.endLine)}`;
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

/** Ends a sentence with a period, unless it already ends with terminal punctuation. */
function endSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Finds the lens finding that a `{report}/{id}` reference names. */
function findSource(
  reference: string,
  reports: readonly NamedLensReport[],
): { reference: string; report: LensReport; finding: LensFinding } {
  const separator = reference.indexOf('/');
  const name = reference.slice(0, separator);
  const id = reference.slice(separator + 1);
  const report = reports.find((candidate) => candidate.name === name)?.report;
  const finding = report?.findings.find((candidate) => candidate.id === id);
  if (report === undefined || finding === undefined) {
    throw new CommandError('invalid-input', `no lens report contains the finding ${reference}`);
  }
  return { reference, report, finding };
}

/** Formats the files of a row that the reviewer read: `all files ({n})` when none is unread, with the reviewer. */
function formatFilesRead({ filesRead, filesNotRead, reviewer }: ReportResult['sensitive'][number]): string {
  if (filesRead.length === 0) return '—';
  const files = filesNotRead.length === 0 ? `all files (${filesRead.length})` : filesRead.join(', ');
  return `${files}, by ${reviewer}`;
}

/** Returns whether a recommendation and a disposition agree, including a changed severity. */
function isSameEntry(entry: QueueEntry, recommendation: Omit<QueueEntry, 'row'>): boolean {
  if (entry.disposition !== recommendation.disposition) return false;
  if (entry.disposition !== 'changed') return true;
  return (
    entry.likelihood === recommendation.likelihood &&
    entry.impact === recommendation.impact &&
    (entry.condition ?? null) === (recommendation.condition ?? null)
  );
}

/** Returns whether a lens report is the supplementary lens's. */
function isSupplementary(report: LensReport): boolean {
  return report.lens.standard === 'Supplementary';
}

/** Resolves which files of each sensitive-code row the reviewer read, from the attestations and any earlier entries. */
function resolveAttestations(
  queue: QueueFile,
  dispositions: Dispositions,
  entryOf: ReadonlyMap<string, Dispositions['items'][number]>,
): Attestation[] {
  const rows = queue.rows.filter((row) => row.type === 'sensitive-code');
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  const sensitiveFiles = new Set(rows.flatMap(({ files }) => files));
  const read = new Set<string>();
  const entries = dispositions.read ?? [];
  for (const entry of entries) {
    const row = rowOf.get(entry);
    if (row !== undefined) for (const file of row.files) read.add(file);
    else if (sensitiveFiles.has(entry)) read.add(entry);
    else {
      throw new CommandError(
        'invalid-input',
        `dispositions.json: ${entry} in \`read\` names neither a sensitive-code row nor a file of one`,
      );
    }
  }
  for (const row of rows) {
    if (entryOf.get(row.id)?.disposition === 'confirmed') for (const file of row.files) read.add(file);
  }
  return rows.map((row) => ({
    row: row.id,
    files: row.files,
    filesRead: row.files.filter((file) => read.has(file)),
    reviewer: entryOf.get(row.id)?.reviewer ?? dispositions.reviewer,
  }));
}

/** Returns a finding row's final severity: its one lens severity when confirmed, the new one when changed. */
function resolveSeverity(row: QueueRow, entry: QueueEntry): ScoredSeverity | null {
  if (row.type !== 'finding' || entry.disposition === 'rejected') return null;
  if (entry.disposition === 'confirmed') {
    const [only] = row.item.severities;
    return only === undefined
      ? null
      : { likelihood: only.likelihood, impact: only.impact, severity: only.severity, condition: only.condition };
  }
  const { likelihood, impact } = entry;
  if (likelihood === undefined || impact === undefined) return null;
  return { likelihood, impact, severity: severityOf(likelihood, impact), condition: entry.condition ?? null };
}

// endregion | Helpers

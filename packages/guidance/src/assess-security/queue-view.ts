/**
 * The reviewer's view of the stage 5 queue: the model that `queue.md` and `queue.html` share, the text of its fields,
 * and the sensitive files that the skill's halt names.
 */
import type { ChallengeItem } from './input-schemas.ts';
import { formatEntry, formatLocation, formatSeverity } from './markdown.ts';
import { decideRuling, queuesUnreadFiles, splitReportName } from './queue.ts';
import type { QueueFile, QueueRow, RulingReason } from './schemas.ts';

/** The row types that the view collapses into one line each: the findings without a ruling and the bookkeeping. */
export type ClassType = 'finding' | 'dismissed-lead' | 'untraced-flow' | 'coverage';

export type EarlierRow = Extract<QueueRow, { type: 'earlier-finding' }>;
export type FindingRow = Extract<QueueRow, { type: 'finding' }>;
export type SensitiveRow = Extract<QueueRow, { type: 'sensitive-code' }>;

/** The name of each collapsed class. */
export const CLASS_TITLES: Readonly<Record<ClassType, string>> = {
  finding: 'Other findings',
  'dismissed-lead': 'Dismissed leads',
  'untraced-flow': 'Untraced flows',
  coverage: 'Unread files',
};

/** The line under each collapsed class: what its rows are, and what `confirmed` and `rejected` record for one. */
export const CLASS_GUIDES: Readonly<Record<ClassType, string>> = {
  finding:
    'Findings that do not need a ruling. `confirmed` keeps one at its lens severity, `changed` sets the stated severity, and `rejected` drops it.',
  'dismissed-lead':
    'Scanner results that the run dismissed. `confirmed` keeps one dismissed, and `rejected` reinstates it as a lead.',
  'untraced-flow':
    "Flows at which a lens's trace stopped. `confirmed` accepts one untraced, and `rejected` records that it needs a trace.",
  coverage:
    'Groups of files that the run did not read. `confirmed` accepts a group unread, and `rejected` records that it needs reading.',
};

/** The heading of a retest's earlier findings. */
export const EARLIER_TITLE = 'Earlier findings to recheck';

/** The line under a retest's earlier findings. */
export const EARLIER_GUIDE =
  'Findings of the earlier run that this retest did not report again. Reply `confirmed` if you read the current code and the flaw is gone, or `rejected` if it is still there, with a reason. These rows take no recommendation.';

/** The line under the findings that need a ruling. */
export const RULING_GUIDE =
  '`confirmed` keeps a finding at its one lens severity, `changed` sets the stated severity, and `rejected` drops it.';

/** The line under the sensitive code. */
export const SENSITIVE_GUIDE =
  'These files handle sign-in, sessions, permissions, cryptography, or secrets, so a conclusion that nothing serious was found rests on a person reading them. Read each file below, starting with its reading guide, then name each file or row read in the reply, one per line, such as `read C01` or `read app/auth/session.ts`. A reply of "as recommended" does not cover these files, and the report lists every file that the reply does not name as not yet reviewed by a person.';

/** How the reviewer replies, stated once under the header. */
export const REPLY_GUIDE =
  'Reply with each override by row ID, such as `M03 rejected: {reason}` or `M04 changed to L2×I3: {reason}`. Every row not named takes its recommendation. The sensitive code takes the lines that its section describes.';

/** The disposition that a row's recommendation sets, or `none` for a row without one. */
export type TallyKey = 'confirmed' | 'changed' | 'rejected' | 'none';

/** One class of rows that the view collapses: every row, the count per recommended disposition, and the exceptions. */
export interface QueueClass {
  type: ClassType;
  rows: QueueRow[];
  tally: Array<{ disposition: TallyKey; count: number }>;
  /** The rows whose recommendation is not `confirmed`, or which lack one. */
  exceptions: QueueRow[];
}

/** The queue in the order in which the reviewer reads it. */
export interface QueueView {
  commit: string;
  briefVersion: number;
  purpose: QueueFile['purpose'];
  readingDepth: QueueFile['readingDepth'];
  rowCount: number;
  /** The findings that need a ruling, in row order, each with the reasons. */
  rulings: Array<{ row: FindingRow; reasons: RulingReason[] }>;
  /** In a retest, the earlier findings that the retest did not report again, in row order. */
  earlier: EarlierRow[];
  sensitive: SensitiveRow[];
  /** The collapsed classes, in the order other findings, dismissed leads, untraced flows, unread files. */
  classes: QueueClass[];
}

/** The table of one class's rows: its column headings and one row of cells per queue row. */
export interface ClassTable {
  header: string[];
  rows: string[][];
}

/** One file of the sensitive-code rows, with the rows whose paths cover it and the items located in it. */
export interface SensitiveFile {
  file: string;
  rows: string[];
  items: string[];
}

/** Builds the table of every row of one class: its column headings and one row of cells per queue row. */
export function buildClassTable({ type, rows }: QueueClass): ClassTable {
  switch (type) {
    case 'finding': {
      const findings = rows.flatMap((row) => (row.type === 'finding' ? [row] : []));
      const hasClosures = findings.some(({ item }) => item.closedFlows !== undefined);
      const hasEarlier = findings.some(({ earlier }) => earlier.length > 0);
      return buildTable(
        [
          'Row',
          'Label',
          'Location',
          'Lens severity',
          ...(hasClosures ? ['Closed traces'] : []),
          ...(hasEarlier ? ['Earlier findings'] : []),
          'Recommendation',
        ],
        findings.map((row) => [
          row.id,
          row.item.label,
          locateRow(row),
          formatLensSeverities(row),
          ...(hasClosures ? [formatClosedFlows(row) || '—'] : []),
          ...(hasEarlier ? [formatEarlierMatches(row) || '—'] : []),
          formatEntry(row.recommendation),
        ]),
      );
    }
    case 'dismissed-lead':
      return buildTable(
        ['Row', 'Tool', 'Rule or advisory', 'Location', 'Reason', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'dismissed-lead'
            ? [
                [
                  row.id,
                  row.tool,
                  row.reference === null ? row.rule : `${row.rule} (${row.reference})`,
                  locateRow(row),
                  row.reason,
                  formatEntry(row.recommendation),
                ],
              ]
            : [],
        ),
      );
    case 'untraced-flow': {
      const flows = rows.flatMap((row) => (row.type === 'untraced-flow' ? [row] : []));
      const hasClosures = flows.some(({ flow }) => flow.closure !== undefined);
      return buildTable(
        [
          'Row',
          'Stopped at',
          'Where the trace stopped',
          'Findings',
          'A targeted read closes it',
          ...(hasClosures ? ['Closing read'] : []),
          'Recommendation',
        ],
        flows.map((row) => [
          row.id,
          locateRow(row),
          row.flow.description,
          row.flow.items.join(', ') || '—',
          row.flow.closableByRead ? 'yes' : 'no',
          ...(hasClosures ? [row.flow.closure?.outcome ?? '—'] : []),
          formatEntry(row.recommendation),
        ]),
      );
    }
    case 'coverage':
      return buildTable(
        ['Row', 'Directory', 'Unread files', 'Reason', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'coverage'
            ? [[row.id, row.directory, String(row.files.length), row.reason, formatEntry(row.recommendation)]]
            : [],
        ),
      );
  }
}

/**
 * Builds the reviewer's view of a queue: the findings that need a ruling, then a retest's earlier findings, then the
 * sensitive code, then one class per remaining kind of row. A queue written before rulings were recorded takes each
 * finding's ruling from `decideRuling`.
 */
export function buildQueueView(queue: QueueFile): QueueView {
  const findings = queue.rows.filter((row) => row.type === 'finding');
  const withReasons = findings.map((row) => ({ row, ...readRuling(row) }));
  const classTypes: ClassType[] = ['finding', 'dismissed-lead', 'untraced-flow'];
  if (queuesUnreadFiles(queue.purpose, queue.readingDepth?.depth)) classTypes.push('coverage');
  return {
    commit: queue.commit,
    briefVersion: queue.briefVersion,
    purpose: queue.purpose,
    readingDepth: queue.readingDepth,
    rowCount: queue.rows.length,
    rulings: withReasons.filter(({ needed }) => needed).map(({ row, reasons }) => ({ row, reasons })),
    earlier: queue.rows.filter((row) => row.type === 'earlier-finding'),
    sensitive: queue.rows.filter((row) => row.type === 'sensitive-code'),
    classes: classTypes.map((type) =>
      buildClass(
        type,
        type === 'finding'
          ? withReasons.filter(({ needed }) => !needed).map(({ row }) => row)
          : queue.rows.filter((row) => row.type === type),
      ),
    ),
  };
}

/**
 * Formats a challenge as `agree: {argument}`, or as `disagrees, would be {disposition}: {argument}`, followed by the
 * evidence that the challenger read, or `—` before the challenge step.
 */
export function formatChallenge(challenge: Omit<ChallengeItem, 'row'> | null | undefined): string {
  if (challenge === null || challenge === undefined) return '—';
  const { verdict, disposition, likelihood, impact, condition, argument, evidence } = challenge;
  const evidenceList = ` (${evidence.join(', ')})`;
  if (verdict === 'agree' || disposition === undefined) return `agrees: ${argument}${evidenceList}`;
  return `disagrees, would be ${formatEntry({ disposition, likelihood, impact, condition, reason: argument })}${evidenceList}`;
}

/** Formats a class's tally followed by its exceptions, as `{tally}. Exceptions: {id} ({disposition}), …`. */
export function formatClassSummary(queueClass: QueueClass): string {
  const exceptions = queueClass.exceptions.map((row) => `${row.id} (${readTallyKey(row)})`).join(', ');
  return exceptions === '' ? formatTally(queueClass) : `${formatTally(queueClass)}. Exceptions: ${exceptions}`;
}

/** Formats the closed traces on which a finding depended, each as its flow and what the read found, or nothing. */
export function formatClosedFlows({ item }: FindingRow): string {
  return (item.closedFlows ?? []).map(({ flow, outcome }) => `${flow}: ${outcome}`).join('; ');
}

/** Formats a finding's confidence, noting a finding seen in passing. */
export function formatConfidence({ item }: FindingRow): string {
  return item.seenInPassing ? `${item.confidence}, seen in passing` : item.confidence;
}

/** Formats a recorded reading depth for the queue's header, as `, reading depth: {depth} ({reason})`. */
export function formatDepth(readingDepth: QueueFile['readingDepth']): string {
  return readingDepth === undefined ? '' : `, reading depth: ${readingDepth.depth} (${readingDepth.reason})`;
}

/**
 * Formats each earlier finding of a finding row as `{finding} linked` or `{finding} carried`, with its status before
 * this run, so that a link to a fixed finding reads as a possible regression.
 */
export function formatEarlierMatches({ earlier }: FindingRow): string {
  return earlier
    .map(
      ({ finding, kind, status }) => `${finding} ${kind === 'link' ? 'linked' : 'carried'}, ${status} before this run`,
    )
    .join('; ');
}

/** Formats an earlier finding's category as `{label} {entry}: {entry name}`. */
export function formatEarlierCategory({ finding }: EarlierRow): string {
  return `${finding.label} ${finding.entry}: ${finding.entryName}`;
}

/** Formats a finding's lens severities, separated by semicolons. */
export function formatLensSeverities({ item }: FindingRow): string {
  return item.severities.map((severity) => formatSeverity(severity)).join('; ');
}

/** Formats a line range as `L{start}–{end}`, or `L{start}` for a single line. */
export function formatRange(startLine: number, endLine: number): string {
  return startLine === endLine ? `L${startLine}` : `L${startLine}–${endLine}`;
}

/**
 * Formats the lens reports that read a sensitive file as `{label}, batch {n}`, separated by semicolons, or `no lens`.
 * A queue from an earlier helper names each report by the stem of its name.
 */
export function formatReaders({ readers, reports }: NonNullable<SensitiveRow['byFile']>[number]): string {
  const listed =
    readers ??
    reports.map((name) => {
      const { stem, batch } = splitReportName(name);
      return { label: stem, batch };
    });
  if (listed.length === 0) return 'no lens';
  return listed.map(({ label, batch }) => (batch === null ? label : `${label}, batch ${batch}`)).join('; ');
}

/** Formats the refuter's verdict as `{verdict} at {severity}: {argument}`, marking an argument made from memory. */
export function formatRefutation({ refutation }: FindingRow): string {
  const memory = refutation.fromMemory ? ' (from memory)' : '';
  return `${refutation.verdict} at ${formatSeverity(refutation.severity)}: ${refutation.argument}${memory}`;
}

/** Formats how the reviewer replies, adding that each earlier finding takes its own disposition when there is one. */
export function formatReplyGuide(view: QueueView): string {
  if (view.earlier.length === 0) return REPLY_GUIDE;
  return `${REPLY_GUIDE} Each earlier finding to recheck takes its own \`confirmed\` or \`rejected\`.`;
}

/** Formats a class's collapsed line as `{count}: {n} {disposition}, …`, or `none` for an empty class. */
export function formatTally({ rows, tally }: QueueClass): string {
  if (rows.length === 0) return 'none';
  const parts = tally.map(({ disposition, count }) =>
    disposition === 'none' ? `${count} without a recommendation` : `${count} ${disposition}`,
  );
  return `${rows.length}: ${parts.join(', ')}`;
}

/** Lists the fields of an earlier finding that the reviewer rechecks, as label and text. */
export function listEarlierFields(row: EarlierRow): Array<[string, string]> {
  const { finding, earlierCommit, inExport } = row;
  return [
    ['Earlier severity', formatSeverity(finding)],
    ['Location at the earlier commit', `${locateRow(row)} (\`${earlierCommit.slice(0, 12)}\`)`],
    ['File in this export', inExport ? 'yes' : 'no'],
    ['Flaw', finding.flaw],
    ['Fix', finding.fixes.join(' ')],
  ];
}

/** Lists the fields of a finding that the reviewer rules on, as label and text. */
export function listFindingFields(row: FindingRow): Array<[string, string]> {
  const closedTraces: Array<[string, string]> =
    row.item.closedFlows === undefined ? [] : [['Closed traces', formatClosedFlows(row)]];
  const earlier: Array<[string, string]> =
    row.earlier.length === 0 ? [] : [['Earlier findings', formatEarlierMatches(row)]];
  return [
    ['Location', locateRow(row)],
    ['Flaw', row.item.flaw],
    ['Lens severity', formatLensSeverities(row)],
    ...closedTraces,
    ...earlier,
    ['Confidence', formatConfidence(row)],
    ['Refuter', formatRefutation(row)],
    ['Recommendation', formatEntry(row.recommendation)],
    ['Challenge', formatChallenge(row.challenge)],
  ];
}

/** Returns a sensitive-code row's files with their items, reports, and guides, those without findings first. */
export function listRowFiles(row: SensitiveRow): NonNullable<SensitiveRow['byFile']> {
  return orderWithoutFindingsFirst(readByFile(row));
}

/**
 * Lists each file of the queue's sensitive-code rows once, those without findings first, each group in the order in
 * which the rows first name its files.
 */
export function listSensitiveFiles(rows: readonly QueueRow[]): SensitiveFile[] {
  const byPath = new Map<string, SensitiveFile>();
  for (const row of rows) {
    if (row.type !== 'sensitive-code') continue;
    for (const { file, items } of readByFile(row)) {
      const listed = byPath.get(file);
      if (listed === undefined) byPath.set(file, { file, rows: [row.id], items: [...items] });
      else listed.rows.push(row.id);
    }
  }
  return orderWithoutFindingsFirst(byPath.values().toArray());
}

/** Returns a row's location as `file:line`, or `—` for a row without one. */
export function locateRow(row: QueueRow): string {
  switch (row.type) {
    case 'finding':
      return formatLocation(row.item.file, row.item.startLine, row.item.endLine);
    case 'earlier-finding':
      return formatLocation(row.finding.file, row.finding.startLine, row.finding.endLine);
    case 'dismissed-lead':
      return formatLocation(row.file, row.startLine);
    case 'untraced-flow':
      return formatLocation(row.flow.file, row.flow.line);
    case 'sensitive-code':
      return row.path;
    case 'coverage':
      return row.directory;
  }
}

// region | Helpers

/** Groups a class's rows by recommended disposition, the most frequent first, and picks out its exceptions. */
function buildClass(type: ClassType, rows: QueueRow[]): QueueClass {
  const counts = new Map<TallyKey, number>();
  for (const row of rows) {
    const key = readTallyKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const tally = counts
    .entries()
    .map(([disposition, count]) => ({ disposition, count }))
    .toArray()
    .toSorted((left, right) => right.count - left.count);
  return { type, rows, tally, exceptions: rows.filter((row) => readTallyKey(row) !== 'confirmed') };
}

/** Pairs column headings with their rows of cells. */
function buildTable(header: string[], rows: string[][]): ClassTable {
  return { header, rows };
}

/** Orders files without findings ahead of those with findings, keeping the order within each group. */
function orderWithoutFindingsFirst<T extends { items: readonly string[] }>(files: readonly T[]): T[] {
  return [...files.filter(({ items }) => items.length === 0), ...files.filter(({ items }) => items.length > 0)];
}

/** Returns a sensitive-code row's files with their items and reports; a queue from an earlier helper lacks them. */
function readByFile(row: SensitiveRow): NonNullable<SensitiveRow['byFile']> {
  return row.byFile ?? row.files.map((file) => ({ file, items: [], reports: [] }));
}

/** Returns a finding's recorded ruling, or decides it for a queue written before rulings were recorded. */
function readRuling(row: FindingRow): { needed: boolean; reasons: RulingReason[] } {
  return row.ruling ?? decideRuling(row.item, row.recommendation, row.challenge ?? null);
}

/** Returns the disposition that a row's recommendation sets, or `none`. */
function readTallyKey(row: QueueRow): TallyKey {
  return row.recommendation?.disposition ?? 'none';
}

// endregion | Helpers

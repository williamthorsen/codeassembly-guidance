/**
 * The reviewer's view of the stage 5 queue: the model that `queue.md` and `queue.html` share, the text of its fields,
 * and the sensitive files that the skill's halt names.
 */
import { SEVERITIES } from './input-schemas.ts';
import { formatEntry, formatLocation, formatPrimaryLocation } from './markdown.ts';
import type { RecordedLimit } from './merge-schemas.ts';
import { decideRuling, queuesUnreadFiles } from './queue.ts';
import { readTopSeverity } from './queue-format.ts';
import type {
  FindingRow,
  FollowUpRow,
  QueueCategory,
  QueueFile,
  QueueRow,
  QueueRowType,
  RulingReason,
  SensitiveRow,
} from './queue-schemas.ts';
import { endSentence } from './report-format.ts';

/** The row types that the view collapses into one line each: the findings without a ruling and the bookkeeping. */
export type ClassType = 'finding' | 'dismissed-lead' | 'untraced-flow' | 'coverage';

/** The collapsed classes that the view expands into a table; other findings expand into finding cards. */
export type TableClassType = Exclude<ClassType, 'finding'>;

/** The name of each collapsed class. */
export const CLASS_TITLES: Readonly<Record<ClassType, string>> = {
  finding: 'Other findings',
  'dismissed-lead': 'Dismissed leads',
  'untraced-flow': 'Untraced flows',
  coverage: 'Unread files',
};

/** The order in which the view counts and samples the kinds of row. */
export const ROW_TYPE_ORDER: readonly QueueRowType[] = [
  'finding',
  'follow-up',
  'dismissed-lead',
  'untraced-flow',
  'sensitive-code',
  'coverage',
];

/** The disposition that a row's recommendation sets, or `none` for a row without one. */
export type TallyKey = 'confirmed' | 'changed' | 'rejected' | 'consolidated' | 'none';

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
  /** The reviewed repository's name; absent from an earlier queue. */
  repository: string | undefined;
  /** The export's scope paths; absent from an earlier queue. */
  scope: string[] | undefined;
  /** The count of each kind of row that the queue contains, in the order of `ROW_TYPE_ORDER`. */
  rowCounts: Array<{ type: QueueRowType; count: number }>;
  /** The first row of each kind that the queue contains, in the order of `ROW_TYPE_ORDER`. */
  firstRows: QueueRow[];
  /** The categories that the labels name, by label; empty for an earlier queue. */
  categories: ReadonlyMap<string, QueueCategory>;
  /**
   * The findings that need a ruling, each with the reasons: the highest severity first, then those that a challenger
   * disputed, then by ID.
   */
  rulings: Array<{ row: FindingRow; reasons: RulingReason[] }>;
  sensitive: SensitiveRow[];
  /** The follow-up rows: those that need an outcome first, then the rest, each group in finding order. */
  followUps: FollowUpRow[];
  /** What the run lacks before its seal, by the row that each entry names, in the order in which `seal` checks it. */
  gaps: GapEntry[];
  /** The collapsed classes, in the order other findings, dismissed leads, untraced flows, unread files. */
  classes: QueueClass[];
  /** The limits of the review that the reviewer recorded, in ID order. */
  limits: RecordedLimit[];
}

/** One entry of the gaps before the seal: the row that it names and what that row lacks. */
export interface GapEntry {
  row: string;
  text: string;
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
export function buildClassTable({ type, rows }: { type: TableClassType; rows: readonly QueueRow[] }): ClassTable {
  switch (type) {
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
        ['Row', 'Directory', 'Files', 'Reason', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'coverage'
            ? [
                [
                  row.id,
                  row.directory,
                  row.files.map((file) => `\`${file}\``).join(', '),
                  row.reason,
                  formatEntry(row.recommendation),
                ],
              ]
            : [],
        ),
      );
  }
}

/**
 * Builds the reviewer's view of a queue: the gaps before the seal, the findings that need a ruling, the follow-ups on
 * earlier findings, then the sensitive code, then one class per remaining kind of row. A queue written before rulings
 * were recorded takes each finding's ruling from `decideRuling`.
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
    repository: queue.repository,
    scope: queue.scope,
    rowCounts: ROW_TYPE_ORDER.map((type) => ({ type, count: listRowsOfType(queue.rows, type).length })).filter(
      ({ count }) => count > 0,
    ),
    firstRows: ROW_TYPE_ORDER.flatMap((type) => listRowsOfType(queue.rows, type).slice(0, 1)),
    categories: new Map((queue.categories ?? []).map((category) => [category.label, category])),
    rulings: withReasons
      .filter(({ needed }) => needed)
      .map(({ row, reasons }) => ({ row, reasons }))
      .toSorted(compareRulings),
    sensitive: queue.rows.filter((row) => row.type === 'sensitive-code'),
    followUps: orderFollowUps(queue.rows.filter((row) => row.type === 'follow-up')),
    gaps: listGapEntries(queue.gaps),
    limits: queue.limits ?? [],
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
 * Formats a class's tally followed by the rows whose recommendation is not `confirmed`, as `{tally}. Not confirmed:
 * {id} ({disposition}), …`.
 */
export function formatClassSummary(queueClass: QueueClass): string {
  const exceptions = queueClass.exceptions.map((row) => `${row.id} (${readTallyKey(row)})`).join(', ');
  return exceptions === '' ? formatTally(queueClass) : `${formatTally(queueClass)} Not confirmed: ${exceptions}.`;
}

/** Formats a category label with the category's name, as `{label}: {name}`, or the label alone without a category. */
export function formatCategoryLabel(label: string, categories: ReadonlyMap<string, QueueCategory>): string {
  const category = categories.get(label);
  return category === undefined ? label : `${label}: ${category.name}`;
}

/**
 * Formats a limit as `{id}: {subject}. {reason} Raised by {reviewer}[ while reading {row}].`, followed by its
 * question for the client when it has one.
 */
export function formatLimit({ id, subject, reason, reviewer, row, question }: RecordedLimit): string {
  const origin = row === undefined ? `Raised by ${reviewer}.` : `Raised by ${reviewer} while reading ${row}.`;
  const asked = question === undefined ? '' : ` Question for the client: ${question}`;
  return `${id}: ${endSentence(subject)} ${endSentence(reason)} ${origin}${asked}`;
}

/**
 * Formats the start of the line that points from the findings that need a ruling to the others, which ends with the
 * other findings' class title, or returns null when every finding needs a ruling.
 */
export function formatOtherFindingsLead({ classes }: QueueView): string | null {
  const count = listFindingRows(classes.find(({ type }) => type === 'finding')?.rows ?? []).length;
  if (count === 0) return null;
  return count === 1
    ? 'The 1 finding that does not need a ruling is under'
    : `The ${count} findings that do not need a ruling are under`;
}

/**
 * Formats a class's collapsed line: its row count, its recommendations, which apply unless the reply names the row,
 * and the rows without one, which the reply must name; or `none` for an empty class.
 */
export function formatTally({ rows, tally }: QueueClass): string {
  if (rows.length === 0) return 'none';
  const recommended = tally.filter(({ disposition }) => disposition !== 'none');
  const unrecommended = tally.find(({ disposition }) => disposition === 'none')?.count ?? 0;
  const parts = [`${rows.length} ${rows.length === 1 ? 'row' : 'rows'}.`];
  if (recommended.length > 0) {
    const list = recommended.map(({ disposition, count }) => `${count} ${disposition}`).join(', ');
    parts.push(`Recommended: ${list}; each applies unless the reply names the row.`);
  }
  if (unrecommended > 0) parts.push(`${unrecommended} without a recommendation, which the reply must name.`);
  return parts.join(' ');
}

/** Returns the finding rows among a class's rows, in row order. */
export function listFindingRows(rows: readonly QueueRow[]): FindingRow[] {
  return rows.flatMap((row) => (row.type === 'finding' ? [row] : []));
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

/**
 * Returns a row's location as `file:line`, followed by `(+N)` when its flaw has N more locations, or `—` for a row
 * without one.
 */
export function locateRow(row: QueueRow): string {
  switch (row.type) {
    case 'finding':
      return formatPrimaryLocation(row.item);
    case 'follow-up':
      return formatPrimaryLocation(row.evidence);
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

/** Returns whether a follow-up row needs the reviewer's outcome: required, without a prefill or a recorded follow-up. */
export function needsOutcome(row: FollowUpRow): boolean {
  return row.required && row.prefill === null && row.followUp === null;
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

/**
 * Lists the gaps before the seal, by the row that each names: an observation without a ruling or a finding text by its
 * finding row, and a contradicting or missing follow-up by its follow-up row.
 */
function listGapEntries(gaps: QueueFile['gaps']): GapEntry[] {
  if (gaps === undefined || gaps === null) return [];
  return [
    ...gaps.unruled.map((observation) => ({ row: `M${observation.slice(1)}`, text: 'the observation has no ruling' })),
    ...gaps.contradicting.map((row) => ({
      row,
      text: "the follow-up's outcome contradicts the ruling on its observation",
    })),
    ...gaps.missing.map((row) => ({ row, text: 'the earlier finding has no follow-up' })),
    ...(gaps.untexted ?? []).map((observation) => ({
      row: `M${observation.slice(1)}`,
      text: 'the finding has no approved client-facing text',
    })),
  ];
}

/** Orders follow-up rows that need an outcome ahead of the rest, keeping the queue's finding order within each group. */
function orderFollowUps(rows: readonly FollowUpRow[]): FollowUpRow[] {
  return [...rows.filter((row) => needsOutcome(row)), ...rows.filter((row) => !needsOutcome(row))];
}

/** Pairs column headings with their rows of cells. */
function buildTable(header: string[], rows: string[][]): ClassTable {
  return { header, rows };
}

/** Orders rulings by highest severity first, then a disputed recommendation before an undisputed one, then by ID. */
function compareRulings(
  left: { row: FindingRow; reasons: readonly RulingReason[] },
  right: { row: FindingRow; reasons: readonly RulingReason[] },
): number {
  const bySeverity = SEVERITIES.indexOf(readTopSeverity(left.row)) - SEVERITIES.indexOf(readTopSeverity(right.row));
  if (bySeverity !== 0) return bySeverity;
  const byChallenge = Number(right.reasons.includes('challenged')) - Number(left.reasons.includes('challenged'));
  if (byChallenge !== 0) return byChallenge;
  if (left.row.id === right.row.id) return 0;
  return left.row.id < right.row.id ? -1 : 1;
}

/** Lists the rows of one type, in queue order. */
function listRowsOfType(rows: readonly QueueRow[], type: QueueRowType): QueueRow[] {
  return rows.filter((row) => row.type === type);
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

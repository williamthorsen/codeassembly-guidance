/**
 * The reviewer's view of the stage 5 queue: the model that `queue.md` and `queue.html` share, the text of its fields,
 * and the sensitive files that the skill's halt names.
 */
import { formatEntry, formatLocation, formatPrimaryLocation } from './markdown.ts';
import type { RecordedLimit } from './merge-schemas.ts';
import { decideRuling, queuesUnreadFiles } from './queue.ts';
import type { FindingRow, FollowUpRow, QueueFile, QueueRow, RulingReason, SensitiveRow } from './queue-schemas.ts';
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

/** The line under the findings that need a ruling. */
export const RULING_GUIDE =
  '`confirmed` keeps a finding at its headline lens severity, the highest of them, `changed` sets the stated severity, and `rejected` drops it.';

/** The line under the sensitive code. */
export const SENSITIVE_GUIDE =
  'These files handle sign-in, sessions, permissions, cryptography, or secrets, so a conclusion that nothing serious was found rests on a person reading them. Read each file below, starting with its reading guide, then name each file or row read in the reply, one per line, such as `read C01` or `read app/auth/session.ts`. A reply of "as recommended" does not cover these files, and the report lists every file that the reply does not name as not yet reviewed by a person.';

/** The line under the limits and the questions that the reviewer recorded. */
export const LIMITS_GUIDE =
  'Limits of the review that the reviewer recorded through `add`, each with the row whose reading raised it and any question for the client. The report lists each one under its limitations.';

/** How the reviewer replies, stated once under the header. */
export const REPLY_GUIDE =
  'Reply with each override by row ID, such as `M03 rejected: {reason}` or `M04 changed to L2×I3: {reason}`. Every row not named takes its recommendation. The sensitive code takes the lines that its section describes.';

/** How the reviewer answers an earlier finding, added to the reply guide in a queue that has follow-up rows. */
export const FOLLOW_UP_REPLY_GUIDE =
  'Answer an earlier finding by its ID, such as `M02 fixed: {reason}` or `M03 duplicate-of M01: {reason}`; a prefilled outcome stands unless the reply names another.';

/** The line under the follow-ups on earlier findings. */
export const FOLLOW_UP_GUIDE =
  'Each earlier finding takes one of its allowed outcomes. "As recommended" accepts each prefilled outcome, and a row that needs an outcome takes the one that the reply names.';

/** The line under the gaps before the seal. */
export const GAP_GUIDE = 'The run is sealed once each entry below is answered.';

/** The tag of a follow-up row that needs the reviewer's outcome. */
export const NEEDS_OUTCOME_TAG = 'Needs an outcome';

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
  rowCount: number;
  /** The findings that need a ruling, in row order, each with the reasons. */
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
    rowCount: queue.rows.length,
    rulings: withReasons.filter(({ needed }) => needed).map(({ row, reasons }) => ({ row, reasons })),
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

/** Formats a class's tally followed by its exceptions, as `{tally}. Exceptions: {id} ({disposition}), …`. */
export function formatClassSummary(queueClass: QueueClass): string {
  const exceptions = queueClass.exceptions.map((row) => `${row.id} (${readTallyKey(row)})`).join(', ');
  return exceptions === '' ? formatTally(queueClass) : `${formatTally(queueClass)}. Exceptions: ${exceptions}`;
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

/** Formats a class's collapsed line as `{count}: {n} {disposition}, …`, or `none` for an empty class. */
export function formatTally({ rows, tally }: QueueClass): string {
  if (rows.length === 0) return 'none';
  const parts = tally.map(({ disposition, count }) =>
    disposition === 'none' ? `${count} without a recommendation` : `${count} ${disposition}`,
  );
  return `${rows.length}: ${parts.join(', ')}`;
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

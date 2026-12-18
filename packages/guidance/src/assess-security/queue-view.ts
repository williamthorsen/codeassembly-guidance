/**
 * The reviewer's view of the stage 5 queue: the model that `queue.md` and `queue.html` share, its Markdown rendering,
 * and the sensitive files that the skill's halt names.
 */
import type { ChallengeItem, Guide } from './input-schemas.ts';
import { formatEntry, formatLocation, formatSeverity, renderTable } from './markdown.ts';
import { decideRuling, queuesUnreadFiles } from './queue.ts';
import type { QueueFile, QueueRow, RulingReason } from './schemas.ts';

/** The row types that the view collapses into one line each: the findings without a ruling and the bookkeeping. */
export type ClassType = 'finding' | 'dismissed-lead' | 'untraced-flow' | 'coverage';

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

/** The line under the findings that need a ruling. */
export const RULING_GUIDE =
  '`confirmed` keeps a finding at its one lens severity, `changed` sets the stated severity, and `rejected` drops it.';

/** The line under the sensitive code. */
export const SENSITIVE_GUIDE =
  'Code on which the all-clear rests. "As recommended" does not dispose of it: `confirmed` attests that the row\'s files were read, and `rejected` records that they still need a review.';

/** How the reviewer replies, stated once under the header. */
export const REPLY_GUIDE =
  'Reply with each override by row ID, such as `M03 rejected: {reason}` or `M04 changed to L2×I3: {reason}`. Every row not named takes its recommendation, and each sensitive-code row takes its own, such as `C01 confirmed`.';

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
  sensitive: SensitiveRow[];
  /** The collapsed classes, in the order other findings, dismissed leads, untraced flows, unread files. */
  classes: QueueClass[];
}

/** One file of the sensitive-code rows, with the rows whose paths cover it and the items located in it. */
export interface SensitiveFile {
  file: string;
  rows: string[];
  items: string[];
}

/**
 * Builds the reviewer's view of a queue: the findings that need a ruling, then the sensitive code, then one class per
 * remaining kind of row. A queue written before rulings were recorded takes each finding's ruling from `decideRuling`.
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

/** Formats a finding's confidence, noting a finding seen in passing. */
export function formatConfidence({ item }: FindingRow): string {
  return item.seenInPassing ? `${item.confidence}, seen in passing` : item.confidence;
}

/** Formats a recorded reading depth for the queue's header, as `, reading depth: {depth} ({reason})`. */
export function formatDepth(readingDepth: QueueFile['readingDepth']): string {
  return readingDepth === undefined ? '' : `, reading depth: ${readingDepth.depth} (${readingDepth.reason})`;
}

/** Formats a finding's lens severities, separated by semicolons. */
export function formatLensSeverities({ item }: FindingRow): string {
  return item.severities.map((severity) => formatSeverity(severity)).join('; ');
}

/** Formats a line range as `L{start}–{end}`, or `L{start}` for a single line. */
export function formatRange(startLine: number, endLine: number): string {
  return startLine === endLine ? `L${startLine}` : `L${startLine}–${endLine}`;
}

/** Formats the refuter's verdict as `{verdict} at {severity}: {argument}`, marking an argument made from memory. */
export function formatRefutation({ refutation }: FindingRow): string {
  const memory = refutation.fromMemory ? ' (from memory)' : '';
  return `${refutation.verdict} at ${formatSeverity(refutation.severity)}: ${refutation.argument}${memory}`;
}

/** Formats a class's collapsed line as `{count}: {n} {disposition}, …`, or `none` for an empty class. */
export function formatTally({ rows, tally }: QueueClass): string {
  if (rows.length === 0) return 'none';
  const parts = tally.map(({ disposition, count }) =>
    disposition === 'none' ? `${count} without a recommendation` : `${count} ${disposition}`,
  );
  return `${rows.length}: ${parts.join(', ')}`;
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

/** Renders the queue as Markdown, in the view's order, with every collapsed row listed at the end. */
export function renderQueue(queue: QueueFile): string {
  const view = buildQueueView(queue);
  const header = `Commit \`${view.commit}\`, brief version ${view.briefVersion}, purpose: ${view.purpose}${formatDepth(view.readingDepth)}. ${view.rowCount} rows.`;
  const rulings =
    view.rulings.length === 0
      ? 'None.'
      : view.rulings.map(({ row, reasons }) => renderRulingFinding(row, reasons)).join('\n\n');
  const sensitive =
    view.sensitive.length === 0 ? 'None.' : view.sensitive.map((row) => renderSensitiveRow(row)).join('\n\n');
  const collapsed = view.classes.map((queueClass) => renderClassLine(queueClass)).join('\n');
  const appendix = view.classes
    .filter(({ rows }) => rows.length > 0)
    .map((queueClass) => `### ${CLASS_TITLES[queueClass.type]}\n\n${renderClassTable(queueClass)}`);
  return [
    '# Review queue',
    header,
    REPLY_GUIDE,
    '## Findings that need a ruling',
    RULING_GUIDE,
    rulings,
    '## Sensitive code to read',
    SENSITIVE_GUIDE,
    sensitive,
    '## Other rows',
    collapsed,
    ...(appendix.length === 0 ? [] : ['## All other rows', ...appendix]),
  ]
    .join('\n\n')
    .concat('\n');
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

/** Folds a value's line breaks into spaces, so that it stays on its list item. */
function foldLines(text: string): string {
  return text.replaceAll(/\s*\n\s*/g, ' ');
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

/** Renders a class as one list line: its title, its tally, and its exceptions. */
function renderClassLine(queueClass: QueueClass): string {
  const exceptions = queueClass.exceptions.map((row) => `${row.id} (${readTallyKey(row)})`).join(', ');
  const exceptionText = exceptions === '' ? '' : `. Exceptions: ${exceptions}`;
  return `- **${CLASS_TITLES[queueClass.type]}**: ${formatTally(queueClass)}${exceptionText}. ${CLASS_GUIDES[queueClass.type]}`;
}

/** Renders the table of every row of one class. */
function renderClassTable({ type, rows }: QueueClass): string {
  switch (type) {
    case 'finding':
      return renderTable(
        ['Row', 'Label', 'Location', 'Lens severity', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'finding'
            ? [[row.id, row.item.label, locateRow(row), formatLensSeverities(row), formatEntry(row.recommendation)]]
            : [],
        ),
      );
    case 'dismissed-lead':
      return renderTable(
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
    case 'untraced-flow':
      return renderTable(
        ['Row', 'Stopped at', 'Where the trace stopped', 'Findings', 'A targeted read closes it', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'untraced-flow'
            ? [
                [
                  row.id,
                  locateRow(row),
                  row.flow.description,
                  row.flow.items.join(', ') || '—',
                  row.flow.closableByRead ? 'yes' : 'no',
                  formatEntry(row.recommendation),
                ],
              ]
            : [],
        ),
      );
    case 'coverage':
      return renderTable(
        ['Row', 'Directory', 'Unread files', 'Reason', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'coverage'
            ? [[row.id, row.directory, String(row.files.length), row.reason, formatEntry(row.recommendation)]]
            : [],
        ),
      );
  }
}

/** Renders one file's reading guide: its purpose, then its decisions and the checks on which other files rely. */
function renderGuide(file: string, guide: Guide): string {
  const decisions = guide.decisions.map(
    ({ startLine, endLine, why }) => `- Decision, ${formatRange(startLine, endLine)}: ${why}`,
  );
  const reliedOn = guide.reliedOnBy.map(
    ({ startLine, endLine, check, items }) =>
      `- Relied on by ${items.join(', ')}, ${formatRange(startLine, endLine)}: ${check}`,
  );
  return [`**\`${file}\`**: ${guide.purpose}`, ...decisions, ...reliedOn].join('\n');
}

/** Renders one finding that needs a ruling as a heading and a list of its fields. */
function renderRulingFinding(row: FindingRow, reasons: readonly RulingReason[]): string {
  const fields = [
    ['Needs a ruling', reasons.join(', ')],
    ['Location', locateRow(row)],
    ['Flaw', row.item.flaw],
    ['Lens severity', formatLensSeverities(row)],
    ['Confidence', formatConfidence(row)],
    ['Refuter', formatRefutation(row)],
    ['Recommendation', formatEntry(row.recommendation)],
    ['Challenge', formatChallenge(row.challenge)],
  ];
  const list = fields.map(([label, value]) => `- ${label}: ${foldLines(value ?? '')}`).join('\n');
  return `### ${row.id}: ${foldLines(row.item.label)}\n\n${list}`;
}

/**
 * Renders one sensitive-code row: a heading, its reading note, its files, and each file's reading guide, the files
 * without findings first.
 */
function renderSensitiveRow(row: SensitiveRow): string {
  const note = row.reading ?? '—';
  const files = listRowFiles(row);
  const table = renderTable(
    ['File', 'Findings', 'Read by'],
    files.map(({ file, items, reports }) => [file, items.join(', ') || '—', reports.join(', ') || 'no lens report']),
  );
  const guides: string[] = [];
  for (const { file, guide } of files) {
    if (guide !== undefined && guide !== null) guides.push(renderGuide(file, guide));
  }
  return [`### ${row.id}: ${row.path}`, `Reading note: ${note}`, table, ...guides].join('\n\n');
}

// endregion | Helpers

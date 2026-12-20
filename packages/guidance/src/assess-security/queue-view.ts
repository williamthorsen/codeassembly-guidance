/**
 * The reviewer's view of the stage 5 queue: the model that `queue.md` and `queue.html` share, the text of its fields,
 * and the sensitive files that the skill's halt names.
 */
import type { ChallengeItem } from './input-schemas.ts';
import { type LocatedHolder, listLocations } from './locations.ts';
import { formatEntry, formatLocation, formatSeverity } from './markdown.ts';
import { decideRuling, queuesUnreadFiles, splitReportName } from './queue.ts';
import type { FollowUpRow, QueueFile, QueueRow, RulingReason } from './schemas.ts';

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
  'These files handle sign-in, sessions, permissions, cryptography, or secrets, so a conclusion that nothing serious was found rests on a person reading them. Read each file below, starting with its reading guide, then name each file or row read in the reply, one per line, such as `read C01` or `read app/auth/session.ts`. A reply of "as recommended" does not cover these files, and the report lists every file that the reply does not name as not yet reviewed by a person.';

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
  /** The follow-up rows: those that need an outcome first, then the rest, each group in finding order. */
  followUps: FollowUpRow[];
  /** What the run lacks before its seal, by the row that each entry names, in the order in which `seal` checks it. */
  gaps: GapEntry[];
  /** The collapsed classes, in the order other findings, dismissed leads, untraced flows, unread files. */
  classes: QueueClass[];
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

/** Formats a follow-up row's allowed outcomes, each as `` `{outcome}` `` and its condition, separated by semicolons. */
export function formatAllowedOutcomes({ allowed }: FollowUpRow): string {
  return allowed
    .map(({ outcome, condition }) => (condition === null ? `\`${outcome}\`` : `\`${outcome}\` ${condition}`))
    .join('; ');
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

/** Formats a finding's lens severities, separated by semicolons. */
export function formatLensSeverities({ item }: FindingRow): string {
  return item.severities.map((severity) => formatSeverity(severity)).join('; ');
}

/** Formats a follow-up row's linked observation: the finding row, how it is linked, and how it is decided so far. */
export function formatLinkedObservation({ link }: FollowUpRow): string {
  if (link === null) return 'none recorded by `match`';
  if (link.row === null) return `outside the export: ${link.reason ?? 'no reason recorded'}`;
  const decided =
    link.decision === null ? 'without a ruling or a recommendation' : `${link.decision} by ${link.source ?? 'the run'}`;
  const reason = link.reason === null ? '' : ` Match reason: ${link.reason}`;
  return `${link.row}, ${link.kind === 'carried' ? 'carried' : 'linked'}, ${decided}.${reason}`;
}

/** Formats a follow-up row's prefilled outcome as `` `{outcome}`: {reason} ``, or `none`. */
export function formatPrefill({ prefill }: FollowUpRow): string {
  return prefill === null ? 'none' : `\`${prefill.outcome}\`: ${prefill.reason}`;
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

/** Formats a class's collapsed line as `{count}: {n} {disposition}, …`, or `none` for an empty class. */
export function formatTally({ rows, tally }: QueueClass): string {
  if (rows.length === 0) return 'none';
  const parts = tally.map(({ disposition, count }) =>
    disposition === 'none' ? `${count} without a recommendation` : `${count} ${disposition}`,
  );
  return `${rows.length}: ${parts.join(', ')}`;
}

/** Lists the fields of a finding that the reviewer rules on, as label and text. */
export function listFindingFields(row: FindingRow): Array<[string, string]> {
  const closedTraces: Array<[string, string]> =
    row.item.closedFlows === undefined ? [] : [['Closed traces', formatClosedFlows(row)]];
  const earlier: Array<[string, string]> =
    row.earlier.length === 0 ? [] : [['Earlier findings', formatEarlierMatches(row)]];
  return [
    ['Location', formatLocations(row.item, true)],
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

/** Lists the fields of a follow-up row that the reviewer answers, as label and text. */
export function listFollowUpFields(row: FollowUpRow): Array<[string, string]> {
  const severity = row.severity === null ? '' : ` at ${formatSeverity(row.severity)}`;
  const recorded: Array<[string, string]> =
    row.followUp === null ? [] : [['Recorded follow-up', formatRecordedFollowUp(row.followUp)]];
  return [
    ['Earlier finding', row.evidence.flaw],
    ['Location', formatLocations(row.evidence, false)],
    ['Status before this run', `${row.status}${severity}`],
    ['Linked observation', formatLinkedObservation(row)],
    ['Allowed outcomes', formatAllowedOutcomes(row)],
    ['Prefilled outcome', formatPrefill(row)],
    ...recorded,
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

/**
 * Returns a row's location as `file:line`, followed by `(+N)` when its flaw has N more locations, or `—` for a row
 * without one.
 */
export function locateRow(row: QueueRow): string {
  switch (row.type) {
    case 'finding':
      return locatePrimary(row.item);
    case 'follow-up':
      return locatePrimary(row.evidence);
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
 * Formats every location of a flaw, separated by semicolons. When there are several and `attributed` is set, each names
 * the lens findings that report the flaw there.
 */
function formatLocations(holder: LocatedHolder, attributed: boolean): string {
  const locations = listLocations(holder);
  const named = attributed && locations.length > 1;
  return locations
    .map(({ file, startLine, endLine, sources }) => {
      const place = formatLocation(file, startLine, endLine);
      return named && sources.length > 0 ? `${place} (${sources.join(', ')})` : place;
    })
    .join('; ');
}

/** Formats a recorded follow-up as `` `{outcome}` `` with what it names, its reviewer, and its reason. */
function formatRecordedFollowUp(followUp: NonNullable<FollowUpRow['followUp']>): string {
  const { outcome, observation, duplicateOf, reviewer, reason } = followUp;
  const named = duplicateOf ?? (observation === null ? null : `M${observation.slice(1)}`);
  return `\`${outcome}\`${named === null ? '' : ` ${named}`} by ${reviewer}: ${reason}`;
}

/**
 * Lists the gaps before the seal, by the row that each names: an observation without a ruling by its finding row,
 * and a contradicting or missing follow-up by its follow-up row.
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
  ];
}

/** Formats a flaw's primary location, followed by `(+N)` when it has N more. */
function locatePrimary(holder: LocatedHolder): string {
  const more = listLocations(holder).length - 1;
  const primary = formatLocation(holder.file, holder.startLine, holder.endLine);
  return more > 0 ? `${primary} (+${more})` : primary;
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

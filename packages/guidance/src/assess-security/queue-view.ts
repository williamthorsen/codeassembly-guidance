/** The reviewer's view of the stage 5 queue: `queue.md`, and the sensitive files that the skill's halt names. */
import type { ChallengeItem, Guide } from './input-schemas.ts';
import { formatEntry, formatLocation, formatSeverity, renderTable } from './markdown.ts';
import { queuesUnreadFiles } from './queue.ts';
import type { QueueFile, QueueRow, QueueRowType, RulingReason } from './schemas.ts';

/** The order of the sections of `queue.md`: the findings, then the code to read, then the bookkeeping rows. */
const SECTION_ORDER: readonly QueueRowType[] = [
  'finding',
  'sensitive-code',
  'dismissed-lead',
  'untraced-flow',
  'coverage',
];

/** The heading of each row type's section of `queue.md`. */
const SECTION_TITLES: Readonly<Record<QueueRowType, string>> = {
  finding: 'Findings',
  'dismissed-lead': 'Dismissed leads',
  'untraced-flow': 'Untraced flows',
  'sensitive-code': 'Sensitive code',
  coverage: 'Coverage',
};

/** The paragraph that opens each section of `queue.md`: why its rows are queued and what each disposition attests. */
const SECTION_GUIDES: Readonly<Record<QueueRowType, string>> = {
  finding:
    'Each finding is queued because no finding is final before a person confirms it. The findings that need a ruling come first: Each has a lens or recommended severity of high or critical, no recommendation, or a challenger who disagrees with the recommendation. `confirmed` makes a finding final at its one lens severity, `changed` makes it final at the severity that the disposition states, and `rejected` drops it from the findings.',
  'sensitive-code':
    "Each file below handles authentication, sessions, authorization, cryptography, or secrets. It is queued so that a person reads the code on which the review's all-clear rests, whether or not a lens reported anything in it; the files without findings come first. The run does not recommend a disposition for this code, and accepting the queue as recommended does not dispose of it: Each row takes a disposition by its ID. `confirmed` attests that the reviewer read the row's files, and `rejected` records that they still need a review.",
  'dismissed-lead':
    'Each scanner result that the run dismissed is queued so that a person checks the reason. `confirmed` keeps it dismissed, and `rejected` reinstates it as a lead.',
  'untraced-flow':
    "Each flow is queued because a lens's trace stopped there, and a finding or an all-clear may rest on what lies beyond it. `confirmed` accepts it untraced, and `rejected` records that it needs a trace.",
  coverage:
    'Each group of files is queued because the run did not read it. `confirmed` accepts the files unread, and `rejected` records that they need reading.',
};

/** One file of the sensitive-code rows, with the rows whose paths cover it and the items located in it. */
export interface SensitiveFile {
  file: string;
  rows: string[];
  items: string[];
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

/** Renders the queue as Markdown: a header, then one section per row type with the fields that the brief lists. */
export function renderQueue(queue: QueueFile): string {
  const queuesUnread = queuesUnreadFiles(queue.purpose, queue.readingDepth?.depth);
  const types = SECTION_ORDER.filter((type) => type !== 'coverage' || queuesUnread);
  const sections = types.map((type) => {
    const rows = queue.rows.filter((row) => row.type === type);
    return `## ${SECTION_TITLES[type]}\n\n${SECTION_GUIDES[type]}\n\n${renderSection(rows)}`;
  });
  const depth = queue.readingDepth === undefined ? '' : formatDepth(queue.readingDepth);
  const header = `Commit \`${queue.commit}\`, brief version ${queue.briefVersion}, purpose: ${queue.purpose}${depth}. ${queue.rows.length} rows, each awaiting a person's disposition.`;
  return `# Review queue\n\n${header}\n\n${sections.join('\n\n')}\n`;
}

// region | Helpers

/**
 * Formats a challenge as `agree: {argument}`, or as `disagree, would be {disposition}: {argument}`, followed by the
 * evidence that the challenger read.
 */
function formatChallenge(challenge: Omit<ChallengeItem, 'row'> | null | undefined): string {
  if (challenge === null || challenge === undefined) return '—';
  const { verdict, disposition, likelihood, impact, condition, argument, evidence } = challenge;
  const evidenceList = ` (${evidence.join(', ')})`;
  if (verdict === 'agree' || disposition === undefined) return `agree: ${argument}${evidenceList}`;
  return `disagree, would be ${formatEntry({ disposition, likelihood, impact, condition, reason: argument })}${evidenceList}`;
}

/** Formats a recorded reading depth for the queue's header, as `, reading depth: {depth} ({reason})`. */
function formatDepth({ depth, reason }: NonNullable<QueueFile['readingDepth']>): string {
  return `, reading depth: ${depth} (${reason})`;
}

/** Formats a line range as `L{start}–{end}`, or `L{start}` for a single line. */
function formatRange(startLine: number, endLine: number): string {
  return startLine === endLine ? `L${startLine}` : `L${startLine}–${endLine}`;
}

/** Formats whether a finding needs a ruling as `yes: {reasons}` or `no`, or `—` for a queue without the record. */
function formatRuling(ruling: { needed: boolean; reasons: readonly RulingReason[] } | undefined): string {
  if (ruling === undefined) return '—';
  return ruling.needed ? `yes: ${ruling.reasons.join(', ')}` : 'no';
}

/** Returns whether a row is a finding that needs the reviewer's ruling. */
function isRulingNeeded(row: QueueRow): boolean {
  return row.type === 'finding' && row.ruling?.needed === true;
}

/** Orders the findings that need a ruling ahead of the rest, keeping the order within each group. */
function orderByRuling(rows: readonly QueueRow[]): QueueRow[] {
  return [...rows.filter((row) => isRulingNeeded(row)), ...rows.filter((row) => !isRulingNeeded(row))];
}

/** Orders files without findings ahead of those with findings, keeping the order within each group. */
function orderWithoutFindingsFirst<T extends { items: readonly string[] }>(files: readonly T[]): T[] {
  return [...files.filter(({ items }) => items.length === 0), ...files.filter(({ items }) => items.length > 0)];
}

/** Returns a sensitive-code row's files with their items and reports; a queue from an earlier helper lacks them. */
function readByFile(row: Extract<QueueRow, { type: 'sensitive-code' }>): NonNullable<typeof row.byFile> {
  return row.byFile ?? row.files.map((file) => ({ file, items: [], reports: [] }));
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

/** Renders the table of one section, whose rows all have one type. */
function renderSection(rows: readonly QueueRow[]): string {
  const [first] = rows;
  switch (first?.type) {
    case 'finding':
      return renderTable(
        [
          'Row',
          'Needs a ruling',
          'Label',
          'Location',
          'Flaw',
          'Lens severity',
          'Confidence',
          'Refuter',
          "Refuter's argument",
          'Recommendation',
          'Challenge',
        ],
        orderByRuling(rows).flatMap((row) => {
          if (row.type !== 'finding') return [];
          const { item, refutation } = row;
          return [
            [
              row.id,
              formatRuling(row.ruling),
              item.label,
              formatLocation(item.file, item.startLine, item.endLine),
              item.flaw,
              item.severities.map((severity) => formatSeverity(severity)).join('; '),
              item.seenInPassing ? `${item.confidence}, seen in passing` : item.confidence,
              `${refutation.verdict}: ${formatSeverity(refutation.severity)}`,
              refutation.fromMemory ? `${refutation.argument} (from memory)` : refutation.argument,
              formatEntry(row.recommendation),
              formatChallenge(row.challenge),
            ],
          ];
        }),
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
                  formatLocation(row.file, row.startLine),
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
                  formatLocation(row.flow.file, row.flow.line),
                  row.flow.description,
                  row.flow.items.join(', ') || '—',
                  row.flow.closableByRead ? 'yes' : 'no',
                  formatEntry(row.recommendation),
                ],
              ]
            : [],
        ),
      );
    case 'sensitive-code':
      return rows.flatMap((row) => (row.type === 'sensitive-code' ? renderSensitiveRow(row) : [])).join('\n\n');
    case 'coverage':
      return renderTable(
        ['Row', 'Directory', 'Unread files', 'Reason', 'Recommendation'],
        rows.flatMap((row) =>
          row.type === 'coverage'
            ? [[row.id, row.directory, String(row.files.length), row.reason, formatEntry(row.recommendation)]]
            : [],
        ),
      );
    case undefined:
      return 'None.';
  }
}

/**
 * Renders one sensitive-code row: a heading, its reading note, its files, and each file's reading guide, the files
 * without findings first.
 */
function renderSensitiveRow(row: Extract<QueueRow, { type: 'sensitive-code' }>): string {
  const note = row.reading ?? '—';
  const files = orderWithoutFindingsFirst(readByFile(row));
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

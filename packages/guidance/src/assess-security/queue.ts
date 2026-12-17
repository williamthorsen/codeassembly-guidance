/** The stage 5 review queue: its rows, one type per human-review trigger, and their Markdown rendering. */
import { CommandError } from './command-error.ts';
import {
  type QueueEntry,
  type ReadingNote,
  type Recommendations,
  type Refutation,
  severityOf,
} from './input-schemas.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { formatEntry, formatLocation, formatSeverity, renderTable } from './markdown.ts';
import {
  type CoverageRecord,
  type ExportRecord,
  type MergedFile,
  type Purpose,
  QUEUE_ROW_TYPES,
  type QueueFile,
  type QueueRow,
  type QueueRowType,
  type ReadingDepth,
  type RunRecord,
  type ScanResult,
} from './schemas.ts';

/** Everything from which `buildQueue` derives the rows. */
export interface QueueInputs {
  briefVersion: RunRecord['briefVersion'];
  merged: MergedFile;
  refutation: Refutation;
  results: readonly ScanResult[];
  coverage: CoverageRecord;
  exported: ExportRecord;
  purpose: Purpose;
  readingDepth: QueueFile['readingDepth'];
  reports: readonly NamedLensReport[];
  sensitive: readonly string[];
  unreadReasons: ReadonlyMap<string, string>;
  recommendations: Recommendations | undefined;
}

/** The heading of each row type's section of `queue.md`, in the queue's order. */
const SECTION_TITLES: Readonly<Record<QueueRowType, string>> = {
  finding: 'Findings',
  'dismissed-lead': 'Dismissed leads',
  'untraced-flow': 'Untraced flows',
  'sensitive-code': 'Sensitive code',
  coverage: 'Coverage',
};

/**
 * Builds the queue: every merged item, every dismissed scanner result, every untraced flow, each `--sensitive` path,
 * and, in a run that queues unread files, each group of them, with the run's recommendation for each row.
 */
export function buildQueue(inputs: QueueInputs): QueueFile {
  const rows: QueueRow[] = [
    ...buildFindingRows(inputs.merged, inputs.refutation),
    ...inputs.results
      .filter((result) => result.disposition === 'dismissed')
      .map((result): QueueRow => ({
        type: 'dismissed-lead',
        id: result.id,
        tool: result.tool,
        rule: result.rule,
        reference: result.reference,
        file: result.file,
        startLine: result.startLine,
        reason: result.reason ?? 'not recorded',
        recommendation: null,
      })),
    ...inputs.merged.untraced.map((flow): QueueRow => ({
      type: 'untraced-flow',
      id: flow.id,
      flow,
      recommendation: null,
    })),
    ...inputs.sensitive.map((sensitivePath, index) => buildSensitiveRow(sensitivePath, index, inputs)),
    ...(queuesUnreadFiles(inputs.purpose, inputs.readingDepth?.depth)
      ? buildCoverageRows(inputs.coverage, inputs.unreadReasons)
      : []),
  ];
  const entries = inputs.recommendations?.items ?? [];
  checkEntries(entries, rows, 'recommendations.json');
  const notes = inputs.recommendations?.reading ?? [];
  checkReadingRows(notes, rows);
  const recommendationOf = new Map(entries.map(({ row, ...entry }) => [row, entry]));
  const noteOf = new Map(notes.map(({ row, note }) => [row, note]));
  return {
    commit: inputs.exported.commit,
    briefVersion: inputs.briefVersion,
    purpose: inputs.purpose,
    ...(inputs.readingDepth !== undefined && { readingDepth: inputs.readingDepth }),
    rows: rows.map((row) =>
      row.type === 'sensitive-code'
        ? { ...row, reading: noteOf.get(row.id) ?? null }
        : { ...row, recommendation: recommendationOf.get(row.id) ?? null },
    ),
  };
}

/**
 * Refuses an entry for a row that the queue does not contain, `changed` on a row that is not a finding, and `confirmed`
 * on a finding whose item has more than one lens severity, which would leave the confirmed severity ambiguous.
 */
export function checkEntries(entries: readonly QueueEntry[], rows: readonly QueueRow[], file: string): void {
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  for (const entry of entries) {
    const row = rowOf.get(entry.row);
    if (row === undefined) throw new CommandError('invalid-input', `${file}: the queue has no row ${entry.row}`);
    if (entry.disposition === 'changed' && row.type !== 'finding') {
      throw new CommandError('invalid-input', `${file}: ${entry.row} is not a finding, so it cannot be changed`);
    }
    if (entry.disposition === 'confirmed' && row.type === 'finding' && row.item.severities.length > 1) {
      throw new CommandError(
        'invalid-input',
        `${file}: ${entry.row} has more than one severity, so it takes \`changed\` with the confirmed severity`,
      );
    }
  }
}

/** Returns whether an exported file is the path or lies under it; `.` covers every file. */
export function isUnder(file: string, sensitivePath: string): boolean {
  return sensitivePath === '.' || file === sensitivePath || file.startsWith(`${sensitivePath}/`);
}

/**
 * Returns whether a run sends its unread files to the queue as coverage rows: a rehearsal, and a review at a
 * risk-based reading depth. A review at full depth needs complete coverage instead.
 */
export function queuesUnreadFiles(purpose: Purpose, depth: ReadingDepth | undefined): boolean {
  return purpose === 'rehearsal' || depth === 'risk-based';
}

/** Renders the queue as Markdown: a header, then one section per row type with the fields that the brief lists. */
export function renderQueue(queue: QueueFile): string {
  const queuesUnread = queuesUnreadFiles(queue.purpose, queue.readingDepth?.depth);
  const types = QUEUE_ROW_TYPES.filter((type) => type !== 'coverage' || queuesUnread);
  const sections = types.map((type) => {
    const rows = queue.rows.filter((row) => row.type === type);
    return `## ${SECTION_TITLES[type]}\n\n${renderSection(rows)}`;
  });
  const depth = queue.readingDepth === undefined ? '' : formatDepth(queue.readingDepth);
  const header = `Commit \`${queue.commit}\`, brief version ${queue.briefVersion}, purpose: ${queue.purpose}${depth}. ${queue.rows.length} rows, each awaiting a person's disposition.`;
  return `# Review queue\n\n${header}\n\n${sections.join('\n\n')}\n`;
}

// region | Helpers

/** Builds a coverage row per group of unread files, numbered `G01`… in the coverage record's order. */
function buildCoverageRows(coverage: CoverageRecord, unreadReasons: ReadonlyMap<string, string>): QueueRow[] {
  return coverage.groups.map(({ directory, files }, index) => ({
    type: 'coverage',
    id: `G${pad(index + 1)}`,
    directory,
    files,
    reason: unreadReasons.get(directory) ?? 'not recorded',
    recommendation: null,
  }));
}

/** Builds a finding row per merged item, each with the refuter's verdict; the refutation must cover each item once. */
function buildFindingRows(merged: MergedFile, refutation: Refutation): QueueRow[] {
  const verdictOf = new Map<string, Refutation['items'][number]>();
  const ids = new Set(merged.items.map((item) => item.id));
  for (const verdict of refutation.items) {
    if (!ids.has(verdict.item))
      throw new CommandError('invalid-input', `refutation.json: no merged item has ID ${verdict.item}`);
    if (verdictOf.has(verdict.item))
      throw new CommandError('invalid-input', `refutation.json: ${verdict.item} appears more than once`);
    verdictOf.set(verdict.item, verdict);
  }
  const missing = merged.items.filter((item) => !verdictOf.has(item.id)).map((item) => item.id);
  if (missing.length > 0) {
    throw new CommandError('invalid-input', `refutation.json does not cover ${missing.join(', ')}`);
  }
  return merged.items.flatMap((item): QueueRow[] => {
    const found = verdictOf.get(item.id);
    if (found === undefined) return [];
    const { verdict, argument, fromMemory, likelihood, impact, condition } = found;
    const row: QueueRow = {
      type: 'finding',
      id: item.id,
      item,
      refutation: {
        verdict,
        argument,
        fromMemory,
        severity: { likelihood, impact, severity: severityOf(likelihood, impact), condition },
      },
      recommendation: null,
    };
    return [row];
  });
}

/** Builds the sensitive-code row of one path: the exported files under it, the items there, and who read them. */
function buildSensitiveRow(sensitivePath: string, index: number, inputs: QueueInputs): QueueRow {
  const files = inputs.exported.files.filter((file) => isUnder(file, sensitivePath));
  const fileSet = new Set(files);
  return {
    type: 'sensitive-code',
    id: `C${pad(index + 1)}`,
    path: sensitivePath,
    files,
    items: inputs.merged.items.filter((item) => fileSet.has(item.file)).map((item) => item.id),
    reports: inputs.reports
      .filter(({ report }) => report.filesRead.some((file) => fileSet.has(file)))
      .map(({ name }) => name),
    reading: null,
    recommendation: null,
  };
}

/** Refuses a reading note for a row that the queue does not contain. */
function checkReadingRows(notes: readonly ReadingNote[], rows: readonly QueueRow[]): void {
  const ids = new Set(rows.map((row) => row.id));
  for (const { row } of notes) {
    if (!ids.has(row)) throw new CommandError('invalid-input', `recommendations.json: the queue has no row ${row}`);
  }
}

/** Formats a recorded reading depth for the queue's header, as `, reading depth: {depth} ({reason})`. */
function formatDepth({ depth, reason }: NonNullable<QueueFile['readingDepth']>): string {
  return `, reading depth: ${depth} (${reason})`;
}

/** Pads a row number to two digits. */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Renders the table of one section, whose rows all have one type. */
function renderSection(rows: readonly QueueRow[]): string {
  const [first] = rows;
  switch (first?.type) {
    case 'finding':
      return renderTable(
        [
          'Row',
          'Label',
          'Location',
          'Flaw',
          'Lens severity',
          'Confidence',
          'Refuter',
          "Refuter's argument",
          'Recommendation',
        ],
        rows.flatMap((row) => {
          if (row.type !== 'finding') return [];
          const { item, refutation } = row;
          return [
            [
              row.id,
              item.label,
              formatLocation(item.file, item.startLine, item.endLine),
              item.flaw,
              item.severities.map((severity) => formatSeverity(severity)).join('; '),
              item.seenInPassing ? `${item.confidence}, seen in passing` : item.confidence,
              `${refutation.verdict}: ${formatSeverity(refutation.severity)}`,
              refutation.fromMemory ? `${refutation.argument} (from memory)` : refutation.argument,
              formatEntry(row.recommendation),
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
      return renderTable(
        ['Row', 'Code', 'Files', 'Findings', 'Read by', 'Reading note'],
        rows.flatMap((row) =>
          row.type === 'sensitive-code'
            ? [
                [
                  row.id,
                  row.path,
                  String(row.files.length),
                  row.items.join(', ') || '—',
                  row.reports.join(', ') || 'no lens report',
                  row.reading ?? '—',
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
    case undefined:
      return 'None.';
  }
}

// endregion | Helpers

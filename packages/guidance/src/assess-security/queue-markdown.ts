/** The Markdown rendering of the stage 5 queue, `queue.md`, in the order of the reviewer's view. */
import type { Guide } from './input-schemas.ts';
import { renderTable } from './markdown.ts';
import {
  buildClassTable,
  buildQueueView,
  CLASS_GUIDES,
  CLASS_TITLES,
  EARLIER_GUIDE,
  EARLIER_TITLE,
  type EarlierRow,
  type FindingRow,
  formatClassSummary,
  formatDepth,
  formatEarlierCategory,
  formatRange,
  formatReaders,
  formatReplyGuide,
  listEarlierFields,
  listFindingFields,
  listRowFiles,
  type QueueClass,
  RULING_GUIDE,
  SENSITIVE_GUIDE,
  type SensitiveRow,
} from './queue-view.ts';
import type { QueueFile, RulingReason } from './schemas.ts';

/** Renders the queue as Markdown, in the view's order, with every collapsed row listed at the end. */
export function renderQueue(queue: QueueFile): string {
  const view = buildQueueView(queue);
  const header = `Commit \`${view.commit}\`, brief version ${view.briefVersion}, purpose: ${view.purpose}${formatDepth(view.readingDepth)}. ${view.rowCount} rows.`;
  const rulings =
    view.rulings.length === 0
      ? 'None.'
      : view.rulings.map(({ row, reasons }) => renderRulingFinding(row, reasons)).join('\n\n');
  const earlier = view.earlier.map((row) => renderEarlierFinding(row));
  const sensitive =
    view.sensitive.length === 0 ? 'None.' : view.sensitive.map((row) => renderSensitiveRow(row)).join('\n\n');
  const collapsed = view.classes.map((queueClass) => renderClassLine(queueClass)).join('\n');
  const appendix = view.classes
    .filter(({ rows }) => rows.length > 0)
    .map((queueClass) => {
      const { header: columns, rows } = buildClassTable(queueClass);
      return `### ${CLASS_TITLES[queueClass.type]}\n\n${renderTable(columns, rows)}`;
    });
  return [
    '# Review queue',
    header,
    formatReplyGuide(view),
    '## Findings that need a ruling',
    RULING_GUIDE,
    rulings,
    ...(earlier.length === 0 ? [] : [`## ${EARLIER_TITLE}`, EARLIER_GUIDE, ...earlier]),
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

/** Folds a value's line breaks into spaces, so that it stays on its list item. */
function foldLines(text: string): string {
  return text.replaceAll(/\s*\n\s*/g, ' ');
}

/** Renders a class as one list line: its title, its tally, and its exceptions. */
function renderClassLine(queueClass: QueueClass): string {
  return `- **${CLASS_TITLES[queueClass.type]}**: ${formatClassSummary(queueClass)}. ${CLASS_GUIDES[queueClass.type]}`;
}

/** Renders one earlier finding as a heading and a list of its fields. */
function renderEarlierFinding(row: EarlierRow): string {
  const list = listEarlierFields(row)
    .map(([label, value]) => `- ${label}: ${foldLines(value)}`)
    .join('\n');
  return `### ${row.id}: ${foldLines(formatEarlierCategory(row))}\n\n${list}`;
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
  const fields: Array<[string, string]> = [['Needs a ruling', reasons.join(', ')], ...listFindingFields(row)];
  const list = fields.map(([label, value]) => `- ${label}: ${foldLines(value)}`).join('\n');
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
    files.map((entry) => [entry.file, entry.items.join(', ') || 'none', formatReaders(entry)]),
  );
  const guides: string[] = [];
  for (const { file, guide } of files) {
    if (guide !== undefined && guide !== null) guides.push(renderGuide(file, guide));
  }
  return [`### ${row.id}: ${row.path}`, `Reading note: ${note}`, table, ...guides].join('\n\n');
}

// endregion | Helpers

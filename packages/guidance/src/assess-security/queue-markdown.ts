/** The Markdown rendering of the stage 5 queue, `queue.md`, in the order of the reviewer's view. */
import { renderTable } from './markdown.ts';
import { formatDepth, formatRange, formatReaders, listFindingFields, listFollowUpFields } from './queue-format.ts';
import type { Guide } from './queue-input-schemas.ts';
import type { FindingRow, FollowUpRow, QueueFile, RulingReason, SensitiveRow } from './queue-schemas.ts';
import {
  buildClassTable,
  buildQueueView,
  CLASS_GUIDES,
  CLASS_TITLES,
  FOLLOW_UP_GUIDE,
  FOLLOW_UP_REPLY_GUIDE,
  formatClassSummary,
  formatLimit,
  formatOtherFindingsLead,
  GAP_GUIDE,
  LIMITS_GUIDE,
  listFindingRows,
  listRowFiles,
  NEEDS_OUTCOME_TAG,
  needsOutcome,
  type QueueClass,
  type QueueView,
  REPLY_GUIDE,
  RULING_GUIDE,
  SENSITIVE_GUIDE,
} from './queue-view.ts';

/** Renders the queue as Markdown, in the view's order, with every collapsed row listed at the end. */
export function renderQueue(queue: QueueFile): string {
  const view = buildQueueView(queue);
  const header = `Commit \`${view.commit}\`, brief version ${view.briefVersion}, purpose: ${view.purpose}${formatDepth(view.readingDepth)}. ${view.rowCount} rows.`;
  const rulings =
    view.rulings.length === 0
      ? 'None.'
      : view.rulings.map(({ row, reasons }) => renderFinding(row, reasons, '###')).join('\n\n');
  const sensitive =
    view.sensitive.length === 0 ? 'None.' : view.sensitive.map((row) => renderSensitiveRow(row)).join('\n\n');
  const gaps = view.gaps.map(({ row, text }) => `- ${row}: ${text}`).join('\n');
  const followUps = view.followUps.map((row) => renderFollowUp(row)).join('\n\n');
  const limits = view.limits.map((limit) => `- ${foldLines(formatLimit(limit))}`).join('\n');
  const collapsed = view.classes.map((queueClass) => renderClassLine(queueClass)).join('\n');
  const appendix = view.classes
    .filter(({ rows }) => rows.length > 0)
    .map((queueClass) => `### ${CLASS_TITLES[queueClass.type]}\n\n${renderClassRows(queueClass)}`);
  return [
    '# Review queue',
    header,
    view.followUps.length === 0 ? REPLY_GUIDE : `${REPLY_GUIDE} ${FOLLOW_UP_REPLY_GUIDE}`,
    ...(gaps === '' ? [] : ['## Before the seal', GAP_GUIDE, gaps]),
    '## Findings that need a ruling',
    formatRulingGuide(view),
    rulings,
    ...(followUps === '' ? [] : ['## Follow-ups on earlier findings', FOLLOW_UP_GUIDE, followUps]),
    '## Sensitive code to read',
    SENSITIVE_GUIDE,
    sensitive,
    ...(limits === '' ? [] : ['## Limits and questions raised in review', LIMITS_GUIDE, limits]),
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

/** Formats the guide of the findings that need a ruling, followed by where the other findings are. */
function formatRulingGuide(view: QueueView): string {
  const lead = formatOtherFindingsLead(view);
  return lead === null ? RULING_GUIDE : `${RULING_GUIDE} ${lead} ${CLASS_TITLES.finding}.`;
}

/** Renders a class as one list line: its title, its tally, and its exceptions. */
function renderClassLine(queueClass: QueueClass): string {
  return `- **${CLASS_TITLES[queueClass.type]}**: ${formatClassSummary(queueClass)}. ${CLASS_GUIDES[queueClass.type]}`;
}

/** Renders every row of a class: each other finding under its own heading, and the other classes as a table. */
function renderClassRows(queueClass: QueueClass): string {
  const { type } = queueClass;
  if (type === 'finding') {
    return listFindingRows(queueClass.rows)
      .map((row) => renderFinding(row, [], '####'))
      .join('\n\n');
  }
  const { header, rows } = buildClassTable({ type, rows: queueClass.rows });
  return renderTable(header, rows);
}

/**
 * Renders one finding as a heading at the given level and a list of its fields, led by why it needs a ruling when it
 * has reasons.
 */
function renderFinding(row: FindingRow, reasons: readonly RulingReason[], level: '###' | '####'): string {
  const ruling: Array<[string, string]> = reasons.length === 0 ? [] : [['Needs a ruling', reasons.join(', ')]];
  const list = [...ruling, ...listFindingFields(row)].map(([label, value]) => `- ${label}: ${foldLines(value)}`);
  return `${level} ${row.id}: ${foldLines(row.item.label)}\n\n${list.join('\n')}`;
}

/** Renders one follow-up row as a heading and a list of its fields, led by a tag when it needs an outcome. */
function renderFollowUp(row: FollowUpRow): string {
  const tags: Array<[string, string]> = needsOutcome(row) ? [['Tag', NEEDS_OUTCOME_TAG]] : [];
  const list = [...tags, ...listFollowUpFields(row)].map(([label, value]) => `- ${label}: ${foldLines(value)}`);
  return `### ${row.id}: ${foldLines(row.evidence.label)}\n\n${list.join('\n')}`;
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

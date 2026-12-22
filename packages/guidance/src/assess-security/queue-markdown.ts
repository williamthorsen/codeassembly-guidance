/** The Markdown rendering of the stage 5 queue, `queue.md`, in the order of the reviewer's view. */
import { renderTable } from './markdown.ts';
import { formatRange, formatReaders, listFindingFields, listFollowUpFields } from './queue-format.ts';
import {
  buildHeader,
  buildSampleReply,
  CLASS_GUIDES,
  FOLLOW_UP_GUIDE,
  formatRulingReasons,
  GAP_GUIDE,
  LEGEND,
  LIMITS_GUIDE,
  listReplyRules,
  NEEDS_OUTCOME_TAG,
  RULING_GUIDE,
  SENSITIVE_GUIDE,
} from './queue-guide.ts';
import type { Guide } from './queue-input-schemas.ts';
import type {
  FindingRow,
  FollowUpRow,
  QueueCategory,
  QueueFile,
  QueueRow,
  RulingReason,
  SensitiveRow,
} from './queue-schemas.ts';
import {
  buildClassTable,
  buildQueueView,
  CLASS_TITLES,
  formatCategoryLabel,
  formatClassSummary,
  formatLimit,
  formatOtherFindingsLead,
  listFindingRows,
  listRowFiles,
  needsOutcome,
  type QueueClass,
  type QueueView,
} from './queue-view.ts';

/**
 * Renders the queue as Markdown, in the view's order, with every collapsed row and the details of every category listed
 * at the end.
 */
export function renderQueue(queue: QueueFile): string {
  const view = buildQueueView(queue);
  const header = buildHeader(view);
  const rulings =
    view.rulings.length === 0
      ? 'None.'
      : view.rulings.map(({ row, reasons }) => renderFinding(row, reasons, '###', view.categories)).join('\n\n');
  const sensitive =
    view.sensitive.length === 0 ? 'None.' : view.sensitive.map((row) => renderSensitiveRow(row)).join('\n\n');
  const gaps = view.gaps.map(({ row, text }) => `- ${row}: ${text}`).join('\n');
  const followUps = view.followUps.map((row) => renderFollowUp(row)).join('\n\n');
  const limits = view.limits.map((limit) => `- ${foldLines(formatLimit(limit))}`).join('\n');
  const collapsed = view.classes.map((queueClass) => renderClassLine(queueClass)).join('\n');
  const appendix = view.classes
    .filter(({ rows }) => rows.length > 0)
    .map((queueClass) => `### ${CLASS_TITLES[queueClass.type]}\n\n${renderClassRows(queueClass, view.categories)}`);
  const sample = buildSampleReply(view);
  const legend = LEGEND.map(([term, text]) => `- **${term}**: ${text}`).join('\n');
  return [
    '# Review queue',
    header,
    listReplyRules(view)
      .map((rule) => `- ${rule}`)
      .join('\n'),
    ...(sample.length === 0 ? [] : ['Sample reply:', ['```text', ...sample, '```'].join('\n')]),
    ...(gaps === '' ? [] : ['## Before the seal', GAP_GUIDE, gaps]),
    '## How to read this page',
    legend,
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
    ...(view.categories.size === 0 ? [] : ['## Categories', ...view.categories.values().map(renderCategory)]),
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

/**
 * Marks a recommendation that departs from what a lens or a scanner reported, `rejected`, `changed`, or
 * `consolidated`, by setting its disposition in bold.
 */
function markRecommendation(text: string, row: QueueRow | undefined): string {
  const disposition = row?.recommendation?.disposition;
  if (disposition === undefined || disposition === 'confirmed' || !text.startsWith(disposition)) return text;
  return `**${disposition}**${text.slice(disposition.length)}`;
}

/** Renders one category's details: its label and name, its Look-for text, its CWEs, and its source. */
function renderCategory(category: QueueCategory): string {
  const cwes = category.cwes.map((cwe) => `[CWE-${cwe}](https://cwe.mitre.org/data/definitions/${cwe}.html)`);
  return [
    `### ${category.label}: ${category.name}`,
    category.lookFor,
    [
      ...(cwes.length === 0 ? [] : [`- CWEs: ${cwes.join(', ')}`]),
      `- Source: ${category.sources.join(', ')}`,
      ...(category.entrySource === null ? [] : [`- Drawn from: ${category.entrySource}`]),
    ].join('\n'),
  ].join('\n\n');
}

/** Renders a class as one list line: its title, its tally, and its exceptions. */
function renderClassLine(queueClass: QueueClass): string {
  const summary = formatClassSummary(queueClass);
  const ending = summary.endsWith('.') ? '' : '.';
  return `- **${CLASS_TITLES[queueClass.type]}**: ${summary}${ending} ${CLASS_GUIDES[queueClass.type]}`;
}

/**
 * Renders every row of a class: each other finding under its own heading, and the other classes as a table whose
 * departing recommendations are marked.
 */
function renderClassRows(queueClass: QueueClass, categories: ReadonlyMap<string, QueueCategory>): string {
  const { type } = queueClass;
  if (type === 'finding') {
    return listFindingRows(queueClass.rows)
      .map((row) => renderFinding(row, [], '####', categories))
      .join('\n\n');
  }
  const { header, rows } = buildClassTable({ type, rows: queueClass.rows });
  const cells = rows.map((row, rowIndex) =>
    row.map((cell, index) =>
      header[index] === 'Recommendation' ? markRecommendation(cell, queueClass.rows[rowIndex]) : cell,
    ),
  );
  return renderTable(header, cells);
}

/**
 * Renders one finding as a heading at the given level, which names its category, and a list of its fields with a
 * departing recommendation marked, led by the sentence that states why it needs a ruling when it has reasons.
 */
function renderFinding(
  row: FindingRow,
  reasons: readonly RulingReason[],
  level: '###' | '####',
  categories: ReadonlyMap<string, QueueCategory>,
): string {
  const list = listFindingFields(row).map(([label, value]) => {
    const text = label === 'Recommendation' ? markRecommendation(value, row) : value;
    return `- ${label}: ${foldLines(text)}`;
  });
  const heading = `${level} ${row.id}: ${foldLines(formatCategoryLabel(row.item.label, categories))}`;
  const ruling = reasons.length === 0 ? [] : [formatRulingReasons(row, reasons)];
  return [heading, ...ruling, list.join('\n')].join('\n\n');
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

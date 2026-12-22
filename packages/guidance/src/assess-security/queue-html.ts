/** The reviewer's page of the stage 5 queue, `queue.html`: a static document without scripts, styled inline. */
import { escapeHtml } from '../lib/escape-html.ts';
import type { RecordedLimit } from './merge-schemas.ts';
import { formatRange, formatReaders, listFindingFields, listFollowUpFields, readTopSeverity } from './queue-format.ts';
import {
  buildHeader,
  CLASS_GUIDES,
  FOLLOW_UP_GUIDE,
  formatRulingReasons,
  GAP_GUIDE,
  LEGEND,
  LIMITS_GUIDE,
  NEEDS_OUTCOME_TAG,
  RULING_GUIDE,
  SENSITIVE_GUIDE,
} from './queue-guide.ts';
import {
  type InlineRenderer,
  type PageContext,
  renderCategoryLabel,
  renderRecommendation,
  renderReplyRules,
} from './queue-html-explanations.ts';
import { FAVICON, STYLES } from './queue-html-styles.ts';
import type { Guide } from './queue-input-schemas.ts';
import type { FindingRow, FollowUpRow, QueueFile, QueueRow, RulingReason, SensitiveRow } from './queue-schemas.ts';
import {
  buildClassTable,
  buildQueueView,
  CLASS_TITLES,
  type ClassType,
  formatClassSummary,
  formatLimit,
  formatOtherFindingsLead,
  type GapEntry,
  listFindingRows,
  listRowFiles,
  needsOutcome,
  type QueueClass,
  type QueueView,
  type TableClassType,
} from './queue-view.ts';

/** The page's title, which also heads it. */
const PAGE_TITLE = 'Security review queue';

/** A `file:line` or `file:start-end` reference in run text, which the page shows as code. */
const LOCATION_PATTERN = /(?<![\w./-])[\w.-]+(?:\/[\w.-]+)*\.\w+:\d+(?:-\d+)?(?![\w-])/g;

/** A severity followed by its score in run text, as `formatSeverity` writes it: `high (L2×I3)`. */
const SCORED_SEVERITY_PATTERN = /\b(critical|high|medium|low) \(L([1-3])×I([1-3])\)/g;

/** The anchor of each class's block, which a link to the class names. */
const CLASS_ANCHORS: Readonly<Record<ClassType, string>> = {
  finding: 'other-findings',
  'dismissed-lead': 'dismissed-leads',
  'untraced-flow': 'untraced-flows',
  coverage: 'unread-files',
};

/**
 * Renders the queue as one HTML document: the gaps before the seal, the findings that need a ruling, the follow-ups on
 * earlier findings, then the sensitive code to read, then one collapsed line per other class. Every value taken from
 * the queue is escaped.
 */
export function renderQueueHtml(queue: QueueFile): string {
  const view = buildQueueView(queue);
  const inline = createInlineRenderer(listRowIds(view));
  const page: PageContext = { inline, categories: view.categories };
  const rulings =
    view.rulings.length === 0
      ? '<p>None.</p>'
      : renderCardGrid(view.rulings.map(({ row, reasons }) => renderFindingCard(row, reasons, page)));
  const sensitive =
    view.sensitive.length === 0
      ? '<p>None.</p>'
      : renderCardGrid(view.sensitive.map((row) => renderSensitiveCard(row, inline)));
  const classes = view.classes.map((queueClass) => renderClass(queueClass, page)).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${PAGE_TITLE}</title>
<link rel="icon" href="${FAVICON}">
<style>${STYLES}</style>
</head>
<body>
<main>
<header>
<h1>${PAGE_TITLE}</h1>
<p class="secondary">${inline(buildHeader(view))}</p>
${renderReplyRules(view, inline)}
</header>
${renderGaps(view.gaps, inline)}<section aria-labelledby="legend">
<h2 id="legend">How to read this page</h2>
<dl class="legend">${LEGEND.map(([term, text]) => `<dt>${inline(term)}</dt><dd>${inline(text)}</dd>`).join('')}</dl>
</section>
<section aria-labelledby="rulings">
<h2 id="rulings">Findings that need a ruling (${view.rulings.length})</h2>
<p class="guide">${inline(RULING_GUIDE)}${renderOtherFindingsPointer(view)}</p>
${rulings}
</section>
${renderFollowUps(view.followUps, inline)}<section aria-labelledby="sensitive">
<h2 id="sensitive">Sensitive code to read (${view.sensitive.length})</h2>
<p class="guide">${inline(SENSITIVE_GUIDE)}</p>
${sensitive}
</section>
${renderLimits(view.limits, inline)}<section aria-labelledby="others">
<h2 id="others">Other rows</h2>
${classes}
</section>
</main>
</body>
</html>
`;
}

// region | Helpers

/**
 * Builds the pattern that matches a row ID in escaped text, or null without rows. An ID matches only as a whole
 * token: not inside a path or a file name, such as `src/M02.ts`, but before a sentence's closing period.
 */
function buildRowIdPattern(rowIds: ReadonlySet<string>): RegExp | null {
  if (rowIds.size === 0) return null;
  const alternatives = [...rowIds]
    .map((id) => escapeHtml(id).replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`))
    .toSorted((left, right) => right.length - left.length);
  return new RegExp(String.raw`(?<![\w./-])(?:${alternatives.join('|')})(?![\w/-]|\.\w)`, 'g');
}

/**
 * Creates the renderer of run text: It escapes the text, renders each backticked span as code, and outside those spans
 * links each of the row IDs, then marks each `file:line` reference as code and each scored severity as a coloured
 * severity with its score as code.
 */
function createInlineRenderer(rowIds: ReadonlySet<string>): InlineRenderer {
  const rowIdPattern = buildRowIdPattern(rowIds);
  return (text) => {
    const parts = text.split('`');
    // An even count of parts means an unpaired backtick, which stays literal in the plain text around it.
    if (parts.length % 2 === 0) parts.splice(-2, 2, `${parts.at(-2) ?? ''}\`${parts.at(-1) ?? ''}`);
    return parts
      .map((part, index) => (index % 2 === 1 ? `<code>${escapeHtml(part)}</code>` : renderPlain(part, rowIdPattern)))
      .join('');
  };
}

/** Lists the ID of every row that the page anchors: each card and each table row. */
function listRowIds(view: QueueView): Set<string> {
  return new Set([
    ...view.rulings.map(({ row }) => row.id),
    ...view.followUps.map(({ id }) => id),
    ...view.sensitive.map(({ id }) => id),
    ...view.classes.flatMap(({ rows }) => rows.map(({ id }) => id)),
  ]);
}

/** Renders a run of cards in the grid that lays them side by side as the page's width allows. */
function renderCardGrid(cards: readonly string[]): string {
  return `<div class="card-grid">\n${cards.join('\n')}\n</div>`;
}

/**
 * Renders one class as a block: its title, its tally, and its exceptions, then its guide, then a disclosure of its
 * finding cards or its table. The disclosure's summary does not contain the exceptions' links, because assistive
 * technology exposes a summary as one button.
 */
function renderClass(queueClass: QueueClass, page: PageContext): string {
  const { inline } = page;
  const { type, rows } = queueClass;
  const title = `<span class="title">${escapeHtml(CLASS_TITLES[type])}</span>`;
  const head = `<p>${title}: ${inline(formatClassSummary(queueClass))}</p>
<p class="guide">${inline(CLASS_GUIDES[type])}</p>`;
  const open = `<div class="card class-block" id="${CLASS_ANCHORS[type]}">`;
  if (rows.length === 0) return `${open}\n${head}\n</div>`;
  const body =
    type === 'finding'
      ? renderCardGrid(listFindingRows(rows).map((row) => renderFindingCard(row, [], page)))
      : renderClassTable(type, rows, inline);
  const label = `Rows of ${CLASS_TITLES[type].toLowerCase()} (${rows.length})`;
  return `${open}
${head}
<details class="group">
<summary>${escapeHtml(label)}</summary>
<div class="details-body">${body}</div>
</details>
</div>`;
}

/**
 * Renders the table of one class's rows in a scroll region that its caption names, each row taking its row ID as its
 * anchor and its header. Every part takes its table role explicitly, because the narrow layout's `display: block`
 * removes the native roles, and each other cell takes its column heading as the label that the narrow layout shows.
 */
function renderClassTable(type: TableClassType, queueRows: readonly QueueRow[], inline: InlineRenderer): string {
  const { header, rows } = buildClassTable({ type, rows: queueRows });
  const captionId = `${CLASS_ANCHORS[type]}-caption`;
  const hasRowHeader = header[0] === 'Row';
  const headCells = header.map((heading) => `<th scope="col" role="columnheader">${escapeHtml(heading)}</th>`).join('');
  const bodyRows = rows
    .map((cells, rowIndex) => {
      const tds = cells.map((cell, index) => {
        if (hasRowHeader && index === 0) return `<th scope="row" role="rowheader">${inline(cell)}</th>`;
        const heading = header[index] ?? '';
        const content =
          heading === 'Recommendation' ? renderRecommendation(cell, queueRows[rowIndex], inline) : inline(cell);
        return `<td role="cell" data-label="${escapeHtml(heading)}"><div class="cell">${content}</div></td>`;
      });
      const id = hasRowHeader && cells[0] !== undefined ? ` id="${escapeHtml(cells[0])}"` : '';
      return `<tr role="row"${id}>${tds.join('')}</tr>`;
    })
    .join('\n');
  return `<div class="table-wrap" role="region" aria-labelledby="${captionId}" tabindex="0"><table role="table" aria-labelledby="${captionId}">
<caption id="${captionId}" class="visually-hidden">${escapeHtml(CLASS_TITLES[type])}</caption>
<thead role="rowgroup"><tr role="row">${headCells}</tr></thead><tbody role="rowgroup">
${bodyRows}
</tbody></table></div>`;
}

/** Renders a link to a queue row from its already escaped ID. */
function renderEscapedRowLink(id: string): string {
  return `<a href="#${id}">${id}</a>`;
}

/**
 * Renders one finding as a card: its ID and its label, which toggles its category's details, its severity tag, the
 * sentence that states why it needs a ruling when it has reasons, and its fields, with a departing recommendation
 * marked.
 */
function renderFindingCard(row: FindingRow, reasons: readonly RulingReason[], page: PageContext): string {
  const { inline } = page;
  const severity = readTopSeverity(row);
  const tag = `<p class="tags"><span class="tag severity severity-${severity}">${escapeHtml(severity)}</span></p>`;
  const ruling = reasons.length === 0 ? '' : `\n<p>${escapeHtml(formatRulingReasons(row, reasons))}</p>`;
  const fields = listFindingFields(row)
    .map(([label, value]) => {
      const valueHtml = label === 'Recommendation' ? renderRecommendation(value, row, inline) : inline(value);
      return `<dt>${escapeHtml(label)}</dt><dd>${valueHtml}</dd>`;
    })
    .join('');
  const heading = renderCategoryLabel(row.item.label, page, (text) => `<h3>${escapeHtml(row.id)}: ${text}</h3>`);
  return `<article class="card" id="${escapeHtml(row.id)}">
${heading}
${tag}${ruling}
<dl>${fields}</dl>
</article>`;
}

/** Renders one follow-up row as a card: its ID and label, its tags, and its fields. */
function renderFollowUpCard(row: FollowUpRow, inline: InlineRenderer): string {
  const tags = [
    ...(needsOutcome(row) ? [`<li class="tag warning">${NEEDS_OUTCOME_TAG}</li>`] : []),
    ...(row.prefill === null ? [] : [`<li class="tag">Prefilled: ${escapeHtml(row.prefill.outcome)}</li>`]),
  ];
  const fields = listFollowUpFields(row)
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${inline(value)}</dd>`)
    .join('');
  const tagList =
    tags.length === 0 ? '' : `\n<ul class="tags" aria-label="State of the follow-up">${tags.join('')}</ul>`;
  return `<article class="card" id="${escapeHtml(row.id)}">
<h3>${escapeHtml(row.id)}: ${inline(row.evidence.label)}</h3>${tagList}
<dl>${fields}</dl>
</article>`;
}

/** Renders the follow-ups on earlier findings, or nothing in a queue without them. */
function renderFollowUps(rows: readonly FollowUpRow[], inline: InlineRenderer): string {
  if (rows.length === 0) return '';
  return `<section aria-labelledby="follow-ups">
<h2 id="follow-ups">Follow-ups on earlier findings (${rows.length})</h2>
<p class="guide">${inline(FOLLOW_UP_GUIDE)}</p>
${renderCardGrid(rows.map((row) => renderFollowUpCard(row, inline)))}
</section>
`;
}

/** Renders the gaps before the seal, each linking the row that it names, or nothing while there are none. */
function renderGaps(gaps: readonly GapEntry[], inline: InlineRenderer): string {
  if (gaps.length === 0) return '';
  const items = gaps.map(({ row, text }) => `<li>${renderRowLink(row)}: ${escapeHtml(text)}</li>`).join('');
  return `<section aria-labelledby="gaps">
<h2 id="gaps">Before the seal (${gaps.length})</h2>
<p class="guide">${inline(GAP_GUIDE)}</p>
<div class="card"><ul class="gap-list">${items}</ul></div>
</section>
`;
}

/** Renders one file's reading guide: its purpose, then its decisions and the checks on which other files rely. */
function renderGuide(guide: Guide, inline: InlineRenderer): string {
  const decisions = guide.decisions.map(
    ({ startLine, endLine, why }) => `<li>Decision, ${formatRange(startLine, endLine)}: ${inline(why)}</li>`,
  );
  const reliedOn = guide.reliedOnBy.map(
    ({ startLine, endLine, check, items }) =>
      `<li>Relied on by ${inline(items.join(', '))}, ${formatRange(startLine, endLine)}: ${inline(check)}</li>`,
  );
  const list = [...decisions, ...reliedOn];
  const listHtml = list.length === 0 ? '' : `<ul class="guide-list">${list.join('')}</ul>`;
  return `<p>${inline(guide.purpose)}</p>${listHtml}`;
}

/** Renders the limits that the reviewer recorded as a section, or nothing when there are none. */
function renderLimits(limits: readonly RecordedLimit[], inline: InlineRenderer): string {
  if (limits.length === 0) return '';
  const items = limits.map((limit) => `<li>${inline(formatLimit(limit))}</li>`).join('');
  return `<section aria-labelledby="limits">
<h2 id="limits">Limits and questions raised in review (${limits.length})</h2>
<p class="guide">${inline(LIMITS_GUIDE)}</p>
<div class="card"><ul class="gap-list">${items}</ul></div>
</section>
`;
}

/** Renders the line that links the other findings' class, after a space, or nothing when there are none. */
function renderOtherFindingsPointer(view: QueueView): string {
  const lead = formatOtherFindingsLead(view);
  if (lead === null) return '';
  return ` ${escapeHtml(lead)} <a href="#${CLASS_ANCHORS.finding}">${escapeHtml(CLASS_TITLES.finding)}</a>.`;
}

/** Escapes text outside a backticked span, linking its row IDs and marking its locations and scored severities. */
function renderPlain(text: string, rowIdPattern: RegExp | null): string {
  const escaped = escapeHtml(text);
  const linked = rowIdPattern === null ? escaped : escaped.replaceAll(rowIdPattern, (id) => renderEscapedRowLink(id));
  return linked
    .replaceAll(LOCATION_PATTERN, (location) => `<code class="location">${location.replaceAll('/', '/<wbr>')}</code>`)
    .replaceAll(
      SCORED_SEVERITY_PATTERN,
      (_match, severity: string, likelihood: string, impact: string) =>
        `<span class="severity severity-${severity}">${severity}</span> ` +
        `<code class="score" title="likelihood ${likelihood} × impact ${impact}">L${likelihood}×I${impact}</code>`,
    );
}

/** Renders a link to the card or the table row of a queue row. */
function renderRowLink(row: string): string {
  return renderEscapedRowLink(escapeHtml(row));
}

/** Renders one sensitive-code row as a card: its path and reading note, then each file with its guide. */
function renderSensitiveCard(row: SensitiveRow, inline: InlineRenderer): string {
  const files = listRowFiles(row)
    .map((entry) => {
      const { file, items, guide } = entry;
      const findings = items.length === 0 ? 'none' : items.join(', ');
      const guideHtml = guide === undefined || guide === null ? '' : renderGuide(guide, inline);
      return `<h4><code>${escapeHtml(file)}</code></h4>
<div class="file-facts">
<p class="secondary">Findings in this file: ${inline(findings)}</p>
<p class="secondary">Read by: ${escapeHtml(formatReaders(entry))}</p>
</div>
${guideHtml}`;
    })
    .join('\n');
  return `<article class="card" id="${escapeHtml(row.id)}">
<h3>${escapeHtml(row.id)}: ${escapeHtml(row.path)}</h3>
<p>Reading note: ${inline(row.reading ?? '—')}</p>
${files}
</article>`;
}

// endregion | Helpers

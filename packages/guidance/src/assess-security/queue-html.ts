/** The reviewer's page of the stage 5 queue, `queue.html`: a static document without scripts, styled inline. */
import { escapeHtml } from '../lib/escape-html.ts';
import type { Severity } from './input-schemas.ts';
import { listSeverities } from './queue.ts';
import { formatDepth, formatRange, formatReaders, listFindingFields, listFollowUpFields } from './queue-format.ts';
import { FAVICON, STYLES } from './queue-html-styles.ts';
import type { Guide } from './queue-input-schemas.ts';
import type { FindingRow, FollowUpRow, QueueFile, QueueRow, RulingReason, SensitiveRow } from './queue-schemas.ts';
import {
  buildClassTable,
  buildQueueView,
  CLASS_GUIDES,
  CLASS_TITLES,
  FOLLOW_UP_GUIDE,
  FOLLOW_UP_REPLY_GUIDE,
  formatClassSummary,
  GAP_GUIDE,
  type GapEntry,
  listFindingRows,
  listRowFiles,
  NEEDS_OUTCOME_TAG,
  needsOutcome,
  type QueueClass,
  REPLY_GUIDE,
  RULING_GUIDE,
  SENSITIVE_GUIDE,
  type TableClassType,
} from './queue-view.ts';

/** The page's title, which also heads it. */
const PAGE_TITLE = 'Security review queue';

/** A `file:line` or `file:start-end` reference in run text, which the page shows as code. */
const LOCATION_PATTERN = /(?<![\w./-])[\w.-]+(?:\/[\w.-]+)*\.\w+:\d+(?:-\d+)?(?![\w-])/g;

/** A severity followed by its score in run text, as `formatSeverity` writes it: `high (L2×I3)`. */
const SCORED_SEVERITY_PATTERN = /\b(critical|high|medium|low) \(L([1-3])×I([1-3])\)/g;

/** The columns of a class table that hold numbers, by heading. */
const NUMBER_COLUMNS: ReadonlySet<string> = new Set(['Unread files']);

/**
 * Renders the queue as one HTML document: the gaps before the seal, the findings that need a ruling, the follow-ups on
 * earlier findings, then the sensitive code to read, then one collapsed line per other class. Every value taken from
 * the queue is escaped.
 */
export function renderQueueHtml(queue: QueueFile): string {
  const view = buildQueueView(queue);
  const header = `Commit ${view.commit}, brief version ${view.briefVersion}, purpose: ${view.purpose}${formatDepth(view.readingDepth)}. ${view.rowCount} rows.`;
  const rulings =
    view.rulings.length === 0
      ? '<p>None.</p>'
      : view.rulings.map(({ row, reasons }) => renderFindingCard(row, reasons)).join('\n');
  const sensitive =
    view.sensitive.length === 0 ? '<p>None.</p>' : view.sensitive.map((row) => renderSensitiveCard(row)).join('\n');
  const classes = view.classes.map((queueClass) => renderClass(queueClass)).join('\n');
  const replyGuide = view.followUps.length === 0 ? REPLY_GUIDE : `${REPLY_GUIDE} ${FOLLOW_UP_REPLY_GUIDE}`;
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
<p class="secondary">${escapeHtml(header)}</p>
<p>${renderInline(replyGuide)}</p>
</header>
${renderGaps(view.gaps)}<section aria-labelledby="rulings">
<h2 id="rulings">Findings that need a ruling (${view.rulings.length})</h2>
<p class="guide">${renderInline(RULING_GUIDE)}</p>
${rulings}
</section>
${renderFollowUps(view.followUps)}<section aria-labelledby="sensitive">
<h2 id="sensitive">Sensitive code to read (${view.sensitive.length})</h2>
<p class="guide">${renderInline(SENSITIVE_GUIDE)}</p>
${sensitive}
</section>
<section aria-labelledby="others">
<h2 id="others">Other rows</h2>
${classes}
</section>
</main>
</body>
</html>
`;
}

// region | Helpers

/** Returns the highest severity that a lens or a `changed` recommendation gives a finding. */
function readTopSeverity(row: FindingRow): Severity {
  const order: Severity[] = ['low', 'medium', 'high', 'critical'];
  let top: Severity = 'low';
  for (const severity of listSeverities(row.item, row.recommendation)) {
    if (order.indexOf(severity) > order.indexOf(top)) top = severity;
  }
  return top;
}

/**
 * Renders one collapsed class: its title and summary in the summary line, then its guide and either its finding cards
 * or its table.
 */
function renderClass(queueClass: QueueClass): string {
  const title = `<span class="title">${escapeHtml(CLASS_TITLES[queueClass.type])}</span>`;
  const summary = `${title}: ${escapeHtml(formatClassSummary(queueClass))}`;
  const guide = `<p class="guide">${renderInline(CLASS_GUIDES[queueClass.type])}</p>`;
  if (queueClass.rows.length === 0) return `<div class="card"><p>${summary}</p>${guide}</div>`;
  const { type } = queueClass;
  const body =
    type === 'finding'
      ? listFindingRows(queueClass.rows)
          .map((row) => renderFindingCard(row, []))
          .join('\n')
      : renderClassTable(type, queueClass.rows);
  return `<details>\n<summary>${summary}</summary>\n<div class="details-body">${guide}${body}</div>\n</details>`;
}

/** Renders the table of one class's rows, each row taking its row ID as its anchor. */
function renderClassTable(type: TableClassType, queueRows: readonly QueueRow[]): string {
  const { header, rows } = buildClassTable({ type, rows: queueRows });
  const headCells = header.map((heading) => `<th scope="col">${escapeHtml(heading)}</th>`).join('');
  const bodyRows = rows
    .map((cells) => {
      const tds = cells.map((cell, index) => {
        const numeric = NUMBER_COLUMNS.has(header[index] ?? '') ? ' class="number"' : '';
        return `<td${numeric}>${renderInline(cell)}</td>`;
      });
      const id = header[0] === 'Row' && cells[0] !== undefined ? ` id="${escapeHtml(cells[0])}"` : '';
      return `<tr${id}>${tds.join('')}</tr>`;
    })
    .join('\n');
  return `<div class="table-wrap"><table><thead><tr>${headCells}</tr></thead><tbody>\n${bodyRows}\n</tbody></table></div>`;
}

/**
 * Renders one finding as a card: its ID and label, its severity tag followed by the reasons why it needs a ruling,
 * and its fields.
 */
function renderFindingCard(row: FindingRow, reasons: readonly RulingReason[]): string {
  const severity = readTopSeverity(row);
  const tags = [
    `<li class="tag severity severity-${severity}">${escapeHtml(severity)}</li>`,
    ...reasons.map((reason) => `<li class="tag">${escapeHtml(reason)}</li>`),
  ].join('');
  const tagsLabel = reasons.length === 0 ? 'Severity' : 'Severity and why a ruling is needed';
  const fields = listFindingFields(row)
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${renderInline(value)}</dd>`)
    .join('');
  return `<article class="card" id="${escapeHtml(row.id)}">
<h3>${escapeHtml(row.id)}: ${renderInline(row.item.label)}</h3>
<ul class="tags" aria-label="${tagsLabel}">${tags}</ul>
<dl>${fields}</dl>
</article>`;
}

/** Renders one follow-up row as a card: its ID and label, its tags, and its fields, linking its finding row. */
function renderFollowUpCard(row: FollowUpRow): string {
  const tags = [
    ...(needsOutcome(row) ? [`<li class="tag warning">${NEEDS_OUTCOME_TAG}</li>`] : []),
    ...(row.prefill === null ? [] : [`<li class="tag">Prefilled: ${escapeHtml(row.prefill.outcome)}</li>`]),
  ];
  const linked = row.link?.row ?? null;
  const fields = listFollowUpFields(row)
    .map(([label, value]) => {
      const html =
        label === 'Linked observation' && linked !== null && value.startsWith(`${linked}, `)
          ? `${renderRowLink(linked)}${renderInline(value.slice(linked.length))}`
          : renderInline(value);
      return `<dt>${escapeHtml(label)}</dt><dd>${html}</dd>`;
    })
    .join('');
  const tagList =
    tags.length === 0 ? '' : `\n<ul class="tags" aria-label="State of the follow-up">${tags.join('')}</ul>`;
  return `<article class="card" id="${escapeHtml(row.id)}">
<h3>${escapeHtml(row.id)}: ${renderInline(row.evidence.label)}</h3>${tagList}
<dl>${fields}</dl>
</article>`;
}

/** Renders the follow-ups on earlier findings, or nothing in a queue without them. */
function renderFollowUps(rows: readonly FollowUpRow[]): string {
  if (rows.length === 0) return '';
  return `<section aria-labelledby="follow-ups">
<h2 id="follow-ups">Follow-ups on earlier findings (${rows.length})</h2>
<p class="guide">${renderInline(FOLLOW_UP_GUIDE)}</p>
${rows.map((row) => renderFollowUpCard(row)).join('\n')}
</section>
`;
}

/** Renders the gaps before the seal, each linking the row that it names, or nothing while there are none. */
function renderGaps(gaps: readonly GapEntry[]): string {
  if (gaps.length === 0) return '';
  const items = gaps.map(({ row, text }) => `<li>${renderRowLink(row)}: ${escapeHtml(text)}</li>`).join('');
  return `<section aria-labelledby="gaps">
<h2 id="gaps">Before the seal (${gaps.length})</h2>
<p class="guide">${renderInline(GAP_GUIDE)}</p>
<div class="card"><ul class="gap-list">${items}</ul></div>
</section>
`;
}

/** Renders one file's reading guide: its purpose, then its decisions and the checks on which other files rely. */
function renderGuide(guide: Guide): string {
  const decisions = guide.decisions.map(
    ({ startLine, endLine, why }) => `<li>Decision, ${formatRange(startLine, endLine)}: ${renderInline(why)}</li>`,
  );
  const reliedOn = guide.reliedOnBy.map(
    ({ startLine, endLine, check, items }) =>
      `<li>Relied on by ${escapeHtml(items.join(', '))}, ${formatRange(startLine, endLine)}: ${renderInline(check)}</li>`,
  );
  const list = [...decisions, ...reliedOn];
  const listHtml = list.length === 0 ? '' : `<ul class="guide-list">${list.join('')}</ul>`;
  return `<p>${renderInline(guide.purpose)}</p>${listHtml}`;
}

/**
 * Escapes text and renders each backticked span in it as code, as `queue.md` shows it. Outside those spans, it also
 * renders each `file:line` reference as code, and each scored severity as a coloured severity with its score as code.
 */
function renderInline(text: string): string {
  const parts = text.split('`');
  // An even count of parts means an unpaired backtick, which stays literal in the plain text around it.
  if (parts.length % 2 === 0) parts.splice(-2, 2, `${parts.at(-2) ?? ''}\`${parts.at(-1) ?? ''}`);
  return parts
    .map((part, index) => (index % 2 === 1 ? `<code>${escapeHtml(part)}</code>` : renderPlain(part)))
    .join('');
}

/** Escapes text outside a backticked span, marking its locations and its scored severities. */
function renderPlain(text: string): string {
  return escapeHtml(text)
    .replaceAll(LOCATION_PATTERN, (location) => `<code>${location.replaceAll('/', '/<wbr>')}</code>`)
    .replaceAll(
      SCORED_SEVERITY_PATTERN,
      (_match, severity: string, likelihood: string, impact: string) =>
        `<span class="severity severity-${severity}">${severity}</span> ` +
        `<code title="likelihood ${likelihood} × impact ${impact}">L${likelihood}×I${impact}</code>`,
    );
}

/** Renders a link to the card or the table row of a queue row. */
function renderRowLink(row: string): string {
  return `<a href="#${escapeHtml(row)}">${escapeHtml(row)}</a>`;
}

/** Renders one sensitive-code row as a card: its path and reading note, then each file with its guide. */
function renderSensitiveCard(row: SensitiveRow): string {
  const files = listRowFiles(row)
    .map((entry) => {
      const { file, items, guide } = entry;
      const findings = items.length === 0 ? 'none' : items.join(', ');
      const guideHtml = guide === undefined || guide === null ? '' : renderGuide(guide);
      return `<h4><code>${escapeHtml(file)}</code></h4>
<div class="file-facts">
<p class="secondary">Findings in this file: ${escapeHtml(findings)}</p>
<p class="secondary">Read by: ${escapeHtml(formatReaders(entry))}</p>
</div>
${guideHtml}`;
    })
    .join('\n');
  return `<article class="card" id="${escapeHtml(row.id)}">
<h3>${escapeHtml(row.id)}: ${escapeHtml(row.path)}</h3>
<p>Reading note: ${renderInline(row.reading ?? '—')}</p>
${files}
</article>`;
}

// endregion | Helpers

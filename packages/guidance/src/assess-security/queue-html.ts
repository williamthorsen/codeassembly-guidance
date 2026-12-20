/** The reviewer's page of the stage 5 queue, `queue.html`: a static document without scripts, styled inline. */
import { escapeHtml } from '../lib/escape-html.ts';
import type { Severity } from './input-schemas.ts';
import { listSeverities } from './queue.ts';
import type { Guide } from './queue-input-schemas.ts';
import type { FollowUpRow, QueueFile, RulingReason } from './queue-schemas.ts';
import {
  buildClassTable,
  buildQueueView,
  CLASS_GUIDES,
  CLASS_TITLES,
  type FindingRow,
  FOLLOW_UP_GUIDE,
  FOLLOW_UP_REPLY_GUIDE,
  formatClassSummary,
  formatDepth,
  formatRange,
  formatReaders,
  GAP_GUIDE,
  type GapEntry,
  listFindingFields,
  listFollowUpFields,
  listRowFiles,
  NEEDS_OUTCOME_TAG,
  needsOutcome,
  type QueueClass,
  REPLY_GUIDE,
  RULING_GUIDE,
  SENSITIVE_GUIDE,
  type SensitiveRow,
} from './queue-view.ts';

/** The page's title, which also heads it. */
const PAGE_TITLE = 'Security review queue';

/**
 * The page's styles. Each text token meets 4.5:1 against every surface on which it is set, in both themes, and the
 * focus ring and the border of each collapsible class meet 3:1 against their surfaces.
 */
const STYLES = `
:root {
  color-scheme: light dark;
  --page: #f7f6f3;
  --surface: #ffffff;
  --text: #1f2328;
  --text-secondary: #57606a;
  --border: #c9ced4;
  --control-border: #7d8590;
  --critical-text: #8b1a1a;
  --critical-surface: #fde8e8;
  --high-text: #8a3b00;
  --high-surface: #ffe8d6;
  --medium-text: #6b5300;
  --medium-surface: #fdf3c4;
  --low-text: #2f4a6b;
  --low-surface: #e5edf6;
  --code-surface: #eef0f2;
  --focus: #0b5cc5;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #15191e;
    --surface: #1e242b;
    --text: #e6eaee;
    --text-secondary: #a7b0ba;
    --border: #46505b;
    --control-border: #6e7681;
    --critical-text: #ffb4b0;
    --critical-surface: #3d1a1a;
    --high-text: #ffbe8a;
    --high-surface: #3a2410;
    --medium-text: #f0d77a;
    --medium-surface: #332c10;
    --low-text: #a9c4e4;
    --low-surface: #1e2a38;
    --code-surface: #2a313a;
    --focus: #6cb2ff;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--page);
  color: var(--text);
  font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif;
}
main { max-width: 72rem; margin: 0 auto; padding: 24px 16px 48px; }
h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; }
h2 { font-size: 20px; line-height: 1.3; margin: 40px 0 4px; }
h3 { font-size: 16px; line-height: 1.4; margin: 0 0 8px; }
h4 { font-size: 15px; margin: 16px 0 4px; }
p { margin: 0 0 8px; }
code { font: 13px/1.4 ui-monospace, 'SF Mono', Menlo, monospace; background: var(--code-surface); padding: 1px 4px; border-radius: 4px; overflow-wrap: break-word; }
h4 code { font-size: 15px; font-weight: 600; padding: 2px 6px; }
.file-facts { margin: 0 0 8px; }
.file-facts > p { margin: 0; }
.secondary { color: var(--text-secondary); font-size: 13px; }
.guide { color: var(--text-secondary); font-size: 13px; margin-bottom: 16px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; margin: 0 0 24px; }
.tags { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
.tag { display: inline-block; border: 1px solid var(--border); border-radius: 4px; padding: 2px 8px; font-size: 13px; line-height: 1.4; }
.severity { font-weight: 600; border-radius: 4px; padding: 0 4px; }
.tag.severity { padding: 2px 8px; border-color: currentcolor; }
.tag.warning { color: var(--medium-text); background: var(--medium-surface); border-color: currentcolor; font-weight: 600; }
a { color: var(--focus); text-decoration: underline; text-underline-offset: 2px; }
a:hover { text-decoration-thickness: 2px; }
a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
ul.gap-list { margin: 0; padding-left: 20px; }
.severity-critical { color: var(--critical-text); background: var(--critical-surface); }
.severity-high { color: var(--high-text); background: var(--high-surface); }
.severity-medium { color: var(--medium-text); background: var(--medium-surface); }
.severity-low { color: var(--low-text); background: var(--low-surface); }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; }
dt { color: var(--text-secondary); font-size: 13px; padding-top: 1px; }
dd { margin: 0; overflow-wrap: anywhere; }
ul.guide-list { margin: 4px 0 0; padding-left: 20px; }
details { background: var(--surface); border: 1px solid var(--control-border); border-radius: 8px; margin: 0 0 12px; }
summary { cursor: pointer; padding: 12px 16px; border-radius: 8px; }
summary:hover { background: var(--code-surface); }
summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.title { font-weight: 600; }
.card > .guide:last-child { margin-bottom: 0; }
details[open] summary { border-bottom: 1px solid var(--control-border); border-radius: 8px 8px 0 0; }
.details-body { padding: 12px 16px 16px; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: start; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid var(--border); }
th { color: var(--text-secondary); font-weight: 600; font-size: 13px; }
td.number { text-align: end; font-variant-numeric: tabular-nums; }
@media (max-width: 600px) {
  dl { grid-template-columns: 1fr; gap: 2px; }
  dd { margin-bottom: 8px; }
  table { min-width: 40rem; }
}
`;

/** The page's icon, a shield, inline so that the page stays one file. */
const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M8 1 2 3.5V8c0 3.3 2.6 6 6 7 3.4-1 6-3.7 6-7V3.5Z' fill='%23b86e00'/%3E%3C/svg%3E";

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
      : view.rulings.map(({ row, reasons }) => renderRulingCard(row, reasons)).join('\n');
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

/** Renders one collapsed class: its title and summary in the summary line, then its guide and its table. */
function renderClass(queueClass: QueueClass): string {
  const title = `<span class="title">${escapeHtml(CLASS_TITLES[queueClass.type])}</span>`;
  const summary = `${title}: ${escapeHtml(formatClassSummary(queueClass))}`;
  const guide = `<p class="guide">${renderInline(CLASS_GUIDES[queueClass.type])}</p>`;
  if (queueClass.rows.length === 0) return `<div class="card"><p>${summary}</p>${guide}</div>`;
  const { header, rows } = buildClassTable(queueClass);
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
  const table = `<div class="table-wrap"><table><thead><tr>${headCells}</tr></thead><tbody>\n${bodyRows}\n</tbody></table></div>`;
  return `<details>\n<summary>${summary}</summary>\n<div class="details-body">${guide}${table}</div>\n</details>`;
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

/** Renders one finding that needs a ruling as a card: its ID and label, its tags, and its fields. */
function renderRulingCard(row: FindingRow, reasons: readonly RulingReason[]): string {
  const severity = readTopSeverity(row);
  const tags = [
    `<li class="tag severity severity-${severity}">${escapeHtml(severity)}</li>`,
    ...reasons.map((reason) => `<li class="tag">${escapeHtml(reason)}</li>`),
  ].join('');
  const fields = listFindingFields(row)
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${renderInline(value)}</dd>`)
    .join('');
  return `<article class="card" id="${escapeHtml(row.id)}">
<h3>${escapeHtml(row.id)}: ${renderInline(row.item.label)}</h3>
<ul class="tags" aria-label="Severity and why a ruling is needed">${tags}</ul>
<dl>${fields}</dl>
</article>`;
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

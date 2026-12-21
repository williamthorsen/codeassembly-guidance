import { escapeHtml } from '../lib/escape-html.ts';
import { type GroupingView, OUTCOMES, type ReportView, STAGES, STATUSES, type StatusId } from './model.ts';
import { type DispositionRecord, EFFECT_IDS, type OutcomeId } from './schema.ts';

/** The ids of the report pages' own elements, which a finding, grouping, or idea cannot take as its anchor. */
export const PAGE_ELEMENT_IDS: ReadonlySet<string> = new Set([
  'about',
  'changes',
  'copy-data',
  'copy-status',
  'effect-all',
  ...EFFECT_IDS.map((id) => `effect-${id}`),
  'effects',
  'expand-all',
  'findings',
  'findings-wrap',
  'group-by',
  'groupings',
  'ideas',
  'legend',
  'legend-toggle',
  'limits',
  'method',
  'no-findings',
  'report',
  'report-data',
  'scope',
  'shown-count',
  'status-filter',
  'summary',
  'unaddressed',
  'unknowns',
  'use-cases',
]);

const STATUS_ICONS: Record<StatusId, IconName> = {
  open: 'circle',
  planned: 'flag',
  prototyped: 'frame',
  fixed: 'check',
  deferred: 'pause',
  declined: 'close',
};

const OUTCOME_ICONS: Record<OutcomeId, IconName> = {
  failed: 'close',
  friction: 'wave',
  completed: 'check',
  'not-exercised': 'circle',
};

const ICON_PATHS = {
  check: 'M3.5 8.5l3 3 6-7',
  circle: 'M8 3.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z',
  close: 'M4 4l8 8M12 4l-8 8',
  copy: 'M6 6h7v7H6zM3 10V3h7',
  flag: 'M4.5 14V3M4.5 3.5h7l-1.8 2.5 1.8 2.5h-7',
  frame: 'M2.5 4h11v8h-11zM2.5 6.5h11',
  legend: 'M3 4.5h1M6.5 4.5h6.5M3 8h1M6.5 8h6.5M3 11.5h1M6.5 11.5h6.5',
  pause: 'M6 4v8M10 4v8',
  target: 'M8 1.5v2.5M8 12v2.5M1.5 8H4M12 8h2.5M8 4a4 4 0 100 8 4 4 0 000-8z',
  wave: 'M2 9c1.5-3 3-3 4.5 0s3 3 4.5 0 2-2 3-1',
} as const;

export type IconName = keyof typeof ICON_PATHS;

/** Serializes a value for a JSON script element, escaping `<` so that the data cannot close the element. */
export function embedJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', String.raw`\u003c`);
}

/** Formats an ISO date as `18 Dec 2026`, in UTC, so that the output does not depend on the machine. */
export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Returns the label of the entry whose id is `id`, or the id itself. */
export function labelOf(entries: readonly { id: string; label: string }[], id: string): string {
  return entries.find((entry) => entry.id === id)?.label ?? id;
}

/** Renders a definition list from term and definition markup. */
export function renderDefinitions(
  entries: readonly (readonly [string, string])[],
  className = 'ur-definitions',
): string {
  const items = entries.map(([term, definition]) => `<div><dt>${term}</dt><dd>${definition}</dd></div>`).join('');
  return `<dl class="${className}">${items}</dl>`;
}

/** Renders a grouping's or an idea's disposition record. */
export function renderDisposition(view: ReportView, record: DispositionRecord | null): string {
  if (record === null) {
    return '<span class="ur-muted">Not triaged</span>';
  }
  const label =
    record.disposition === 'ticket'
      ? `Ticket ${record.ticket === undefined ? '' : renderReference(view, record.ticket, 'issues')}`
      : labelOf(STATUSES, record.disposition);
  return `<span>${label}${record.note === undefined ? '' : `. ${renderText(record.note)}`}</span>`;
}

/** Renders the chip of an effect, labelled from the report's effects, with a count when one is given. */
export function renderEffectTag(effects: readonly { id: string; label: string }[], id: string, count?: number): string {
  const label = labelOf(effects, id);
  return `<span class="ur-tag ur-effect-${escapeHtml(id)}">${escapeHtml(label)}${count === undefined ? '' : ` ${count}`}</span>`;
}

/** Renders a 16px line icon. */
export function renderIcon(name: IconName): string {
  return `<svg viewBox="0 0 16 16" class="ur-icon" aria-hidden="true"><path d="${ICON_PATHS[name]}"/></svg>`;
}

/** Renders a list of ids as links to their rows, separated by commas. */
export function renderLinks(ids: readonly string[]): string {
  return ids.map((id) => `<a href="#${escapeHtml(id)}">${escapeHtml(id)}</a>`).join(', ');
}

/** Renders the chip of a use case's outcome, with a count when one is given. */
export function renderOutcomeTag(id: OutcomeId, count?: number): string {
  return `<span class="ur-tag ur-state ur-outcome-${id}">${renderIcon(OUTCOME_ICONS[id])}${escapeHtml(labelOf(OUTCOMES, id))}${count === undefined ? '' : ` ${count}`}</span>`;
}

/** Renders a list of file paths. */
export function renderPaths(items: readonly string[]): string {
  return `<ul class="ur-paths">${items.map((item) => `<li><code>${escapeHtml(item)}</code></li>`).join('')}</ul>`;
}

/** Renders a ticket or pull request reference such as `#431` as a link into the repository, or as text otherwise. */
export function renderReference(view: ReportView, reference: string, kind: 'issues' | 'pull'): string {
  const number = /^#(\d+)$/.exec(reference)?.[1];
  if (number === undefined) {
    return escapeHtml(reference);
  }
  const href = `https://github.com/${view.subject.repository}/${kind}/${number}`;
  return `<a href="${escapeHtml(href)}">${escapeHtml(reference)}</a>`;
}

/** Renders a section with its heading. */
export function renderSection(id: string, title: string, ...children: string[]): string {
  return `<section aria-labelledby="${id}">\n<h2 id="${id}">${title}</h2>\n${children.join('\n')}\n</section>`;
}

/** Renders a labelled select whose first option is selected. */
export function renderSelect(id: string, label: string, options: readonly { id: string; label: string }[]): string {
  const items = options
    .map(
      (option, index) =>
        `<option value="${option.id}"${index === 0 ? ' selected' : ''}>${escapeHtml(option.label)}</option>`,
    )
    .join('');
  return `<div class="ur-control"><label for="${id}">${label}</label><select id="${id}" class="ur-select">${items}</select></div>`;
}

/** Lists each solution record of a grouping in stage order, with its pull request and files. */
export function renderSolutionHistory(view: ReportView, grouping: GroupingView): string {
  const items = grouping.solutions.map((solution) => {
    const pullRequest =
      solution.pullRequest === undefined ? '' : `, pull request ${renderReference(view, solution.pullRequest, 'pull')}`;
    const files = solution.files === undefined ? '' : renderPaths(solution.files);
    return `<li><span class="stage">${labelOf(STAGES, solution.stage)}${pullRequest}</span><span>${renderText(solution.text)}</span>${files}</li>`;
  });
  return `<ol class="history">${items.join('')}</ol>`;
}

/** Renders one stat of a summary strip: a count, its label, and the tags that break it down. */
export function renderStat(count: number | string, label: string, tags: readonly string[]): string {
  const breakdown = tags.length > 0 ? `<div class="tags">${tags.join('')}</div>` : '';
  return `<div class="stat"><div><strong>${count}</strong><span class="label">${label}</span></div>${breakdown}</div>`;
}

/** Renders the chip of a status, with its icon. */
export function renderStatusTag(id: StatusId, label: string = labelOf(STATUSES, id)): string {
  return `<span class="ur-tag ur-state ur-status-${id}">${renderIcon(STATUS_ICONS[id])}${escapeHtml(label)}</span>`;
}

/**
 * Renders a table in a region that scrolls sideways inside itself. The region's label differs from its section's
 * heading, so that the two landmarks do not share a name.
 */
export function renderTable(label: string, columns: readonly string[], rows: readonly string[]): string {
  const head = columns.map((column) => `<th scope="col">${column}</th>`).join('');
  return `<div class="wrap" tabindex="0" role="region" aria-label="${label}"><table><thead><tr>${head}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div>`;
}

/** Escapes report text and renders each backticked span as code. */
export function renderText(text: string): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part) =>
      part.startsWith('`') && part.length > 2 ? `<code>${escapeHtml(part.slice(1, -1))}</code>` : escapeHtml(part),
    )
    .join('');
}

/** Renders a toggle button whose pressed state the script keeps. */
export function renderToggle(id: string, className: string, label: string, pressed: boolean, value: string): string {
  return `<button type="button" class="${className}" id="${id}" data-effect="${escapeHtml(value)}" aria-pressed="${String(pressed)}">${escapeHtml(label)}</button>`;
}

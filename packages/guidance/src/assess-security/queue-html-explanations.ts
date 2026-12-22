/**
 * The parts of the reviewer's queue page, `queue.html`, that explain its rows: a category label's panel, the mark on a
 * departing recommendation, and the reply rules with the sample reply.
 */
import { escapeHtml } from '../lib/escape-html.ts';
import { buildSampleReply, listReplyRules } from './queue-guide.ts';
import type { QueueCategory, QueueRow } from './queue-schemas.ts';
import { formatCategoryLabel, type QueueView } from './queue-view.ts';

/** The icon of a marked recommendation: a circled exclamation mark, drawn in the mark's colour. */
const MARK_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 4v5M8 11.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/** Escapes text and marks it up as `queue.md` shows it, linking each ID of a row on the page. */
export type InlineRenderer = (text: string) => string;

/** What a card or a table needs from the page: the inline renderer and the categories that the labels name. */
export interface PageContext {
  inline: InlineRenderer;
  categories: ReadonlyMap<string, QueueCategory>;
}

/** Renders a label as the toggle of a panel with its category's details, or as text without a recorded category. */
export function renderCategoryLabel(label: string, page: PageContext, wrap: (text: string) => string): string {
  const { inline, categories } = page;
  const category = categories.get(label);
  const text = inline(formatCategoryLabel(label, categories));
  if (category === undefined) return wrap(text);
  const cwes = category.cwes.map(
    (cwe) => `<a href="https://cwe.mitre.org/data/definitions/${cwe}.html">CWE-${cwe}</a>`,
  );
  const sources = category.sources.map((url) => `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`);
  const panel = [
    `<p>${inline(category.lookFor)}</p>`,
    ...(cwes.length === 0 ? [] : [`<p class="secondary">CWEs: ${cwes.join(', ')}</p>`]),
    `<p class="secondary">Source: ${sources.join(', ')}</p>`,
    ...(category.entrySource === null ? [] : [`<p class="secondary">Drawn from: ${inline(category.entrySource)}</p>`]),
  ].join('');
  return `<details class="category"><summary>${wrap(text)}</summary><div class="category-panel">${panel}</div></details>`;
}

/**
 * Renders a recommendation's text, marking one that departs from what a lens or a scanner reported, `rejected`,
 * `changed`, or `consolidated`, with an icon and its disposition in bold, so that it stands apart from a `confirmed`
 * one.
 */
export function renderRecommendation(text: string, row: QueueRow | undefined, inline: InlineRenderer): string {
  const disposition = row?.recommendation?.disposition;
  if (disposition === undefined || disposition === 'confirmed' || !text.startsWith(disposition)) return inline(text);
  return `<span class="mark">${MARK_ICON}${disposition}</span>${inline(text.slice(disposition.length))}`;
}

/** Renders the reply rules as a list, then the sample reply. */
export function renderReplyRules(view: QueueView, inline: InlineRenderer): string {
  const rules = listReplyRules(view)
    .map((rule) => `<li>${inline(rule)}</li>`)
    .join('');
  const sample = buildSampleReply(view)
    .map((line) => escapeHtml(line))
    .join('\n');
  const sampleHtml = sample === '' ? '' : `<p class="secondary">Sample reply:</p>\n<pre><code>${sample}</code></pre>`;
  return `<ul class="rules">${rules}</ul>\n${sampleHtml}`;
}

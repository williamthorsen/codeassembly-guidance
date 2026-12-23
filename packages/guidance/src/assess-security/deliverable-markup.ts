/** The HTML building blocks that the sections of a security review's deliverable share. */
import { Marked } from 'marked';

import { escapeHtml } from '../lib/escape-html.ts';
import type { Score, Severity } from './input-schemas.ts';
import type { ScoredSeverity } from './queue-schemas.ts';
import type { ReportResult } from './report.ts';
import type { DocumentFacts } from './report-input-schemas.ts';
import type { ReportBlock } from './report-template.ts';

/** What a section renders from: the report, the cover's facts, and the brief's likelihood and impact definitions. */
export interface SectionContext {
  report: ReportResult;
  document: DocumentFacts;
  severityDefinitions: string;
}

/** Capitalizes the first letter of a word. */
export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A label and its value, which is already HTML. */
export type Fact = readonly [label: string, value: string];

/** Builds a fact, typed as one where an array literal would widen it. */
export function fact(label: string, value: string): Fact {
  return [label, value];
}

/** Formats a likelihood and an impact in words: `Likelihood: Medium, Impact: High`. */
export function formatScores({ likelihood, impact }: Pick<ScoredSeverity, 'impact' | 'likelihood'>): string {
  return `Likelihood: ${SCORE_WORDS[likelihood]}, Impact: ${SCORE_WORDS[impact]}`;
}

/** The mark of a value that a cell does not have. */
export const NO_VALUE = '—';

export const NONE = '<p>None.</p>';

/** Renders a severity as a tag whose label is the severity's word. */
export function renderBadge(severity: Severity): string {
  return `<span class="badge badge-${severity}">${capitalize(severity)}</span>`;
}

/** Renders label and value pairs as a definition list. */
export function renderFacts(facts: readonly Fact[]): string {
  const rows = facts.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${value}</dd>`);
  return `<dl class="facts">\n${rows.join('\n')}\n</dl>`;
}

/** Renders a labelled block of Markdown. */
export function renderLabelled(label: string, markdown: string): string {
  return `<p><strong>${label}</strong></p>\n${renderMarkdown(markdown)}`;
}

/** Renders items as a list, ordered when asked. */
export function renderList(items: readonly string[], ordered = false): string {
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>\n${items.map((item) => `<li>${item}</li>`).join('\n')}\n</${tag}>`;
}

/**
 * Renders Markdown that the run or the reviewer wrote, with raw HTML shown as text and only web and mail links kept.
 */
export function renderMarkdown(text: string): string {
  return MARKDOWN.parse(text, { async: false });
}

/**
 * Renders the severity grid with its axes named in words: impact across the columns and likelihood down the rows, from
 * high to low. `fill` gives the content of each cell.
 */
export function renderMatrix(fill: (likelihood: Score, impact: Score) => string): string {
  const rows = SCORES.toReversed().map((likelihood, index) => {
    const axis = index === 0 ? `<th rowspan="${SCORES.length}" scope="rowgroup">Likelihood</th>` : '';
    const cells = SCORES.map((impact) => `<td>${fill(likelihood, impact)}</td>`).join('');
    return `<tr>${axis}<th scope="row">${SCORE_WORDS[likelihood]}</th>${cells}</tr>`;
  });
  return [
    '<table class="matrix">',
    `<thead><tr><td colspan="2" rowspan="2"></td><th colspan="${SCORES.length}" scope="colgroup">Impact</th></tr>`,
    `<tr>${SCORES.map((impact) => `<th scope="col">${SCORE_WORDS[impact]}</th>`).join('')}</tr></thead>`,
    `<tbody>\n${rows.join('\n')}\n</tbody>`,
    '</table>',
  ].join('\n');
}

/** Renders paths as code, separated by commas, or `None`. */
export function renderPaths(paths: readonly string[]): string {
  return paths.map((value) => `<code>${escapeHtml(value)}</code>`).join(', ') || 'None';
}

/** Wraps a section's body in a `section` with the block's name as its ID, under a heading of the level given. */
export function renderSection(id: ReportBlock, title: string, body: string, level: 2 | 3 = 2): string {
  return `<section id="${id}">\n<h${level}>${title}</h${level}>\n${body}\n</section>`;
}

/** Renders a table whose cells are already HTML, end-aligning the columns of counts. */
export function renderTable(
  header: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
  countColumns: ReadonlySet<number> = new Set(),
): string {
  const head = header.map((cell) => `<th scope="col">${cell}</th>`).join('');
  const body = rows.map(
    (cells) =>
      `<tr>${cells.map((cell, index) => `<td${countColumns.has(index) ? ' class="count"' : ''}>${cell}</td>`).join('')}</tr>`,
  );
  return `<table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${body.join('\n')}\n</tbody>\n</table>`;
}

// region | Helpers

const MARKDOWN = new Marked({
  gfm: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    image({ text }) {
      return escapeHtml(text);
    },
    link({ href, text }) {
      return SAFE_LINK_PATTERN.test(href) ? false : escapeHtml(text);
    },
  },
});

/** A link target that the deliverable keeps: a web address or a mail address. */
const SAFE_LINK_PATTERN = /^(?:https?:|mailto:)/i;

/** The word of each likelihood and impact score, as the brief's severity scale names it. */
const SCORE_WORDS: Readonly<Record<Score, string>> = { 1: 'Low', 2: 'Medium', 3: 'High' };

const SCORES: readonly Score[] = [1, 2, 3];

// endregion | Helpers

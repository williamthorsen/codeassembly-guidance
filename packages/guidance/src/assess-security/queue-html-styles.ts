/** The inline stylesheet and the favicon of the reviewer's queue page, `queue.html`. */
import { SEVERITY_COLORS } from './severity-colors.ts';

/**
 * The page's styles. Each text token meets 4.5:1 against every surface on which it is set, in both themes, and the
 * focus ring, the outline or bar of the row that a fragment reaches, the border of each collapsible class, the edge
 * of each category panel, and the edge of a table's scroll shadow meet 3:1 against their surfaces. The page spans the
 * viewport: Each run of cards flows into a grid that adds a column as the width allows, and each block of running text
 * and each table cell's content keeps its own line-length cap. Below 600px each table row stacks into lines that its
 * cells' `data-label` attributes label.
 */
export const STYLES = `
:root {
  color-scheme: light dark;
  --page: #f7f6f3;
  --surface: #ffffff;
  --text: #1f2328;
  --text-secondary: #57606a;
  --border: #c9ced4;
  --control-border: #7d8590;
  --critical-text: ${SEVERITY_COLORS.critical.text};
  --critical-surface: ${SEVERITY_COLORS.critical.surface};
  --high-text: ${SEVERITY_COLORS.high.text};
  --high-surface: ${SEVERITY_COLORS.high.surface};
  --medium-text: ${SEVERITY_COLORS.medium.text};
  --medium-surface: ${SEVERITY_COLORS.medium.surface};
  --low-text: ${SEVERITY_COLORS.low.text};
  --low-surface: ${SEVERITY_COLORS.low.surface};
  --code-surface: #eef0f2;
  --focus: #0b5cc5;
  --link: #0b5cc5;
  --mark-text: #6b2d91;
  --mark-surface: #f3e8fb;
  --measure: 72ch;
  --cell-measure: 60ch;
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
    --link: #6cb2ff;
    --mark-text: #d9b3f5;
    --mark-surface: #2f1f3d;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--page);
  color: var(--text);
  font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif;
}
main { padding: 24px 16px 48px; }
:is(p, li, dd, h3, .category-panel) { max-width: var(--measure); }
h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; }
h2 { font-size: 20px; line-height: 1.3; margin: 40px 0 4px; }
h3 { font-size: 16px; line-height: 1.4; margin: 0 0 8px; }
h4 { font-size: 15px; margin: 16px 0 4px; }
p { margin: 0 0 8px; }
code { font: 14px/1.4 ui-monospace, 'SF Mono', Menlo, monospace; background: var(--code-surface); padding: 1px 4px; border-radius: 4px; overflow-wrap: break-word; }
h4 code { font-size: 15px; font-weight: 600; padding: 2px 6px; }
code.score { font-size: 13px; }
.file-facts { margin: 0 0 8px; }
.file-facts > p { margin: 0; }
.secondary { color: var(--text-secondary); font-size: 13px; }
.guide { color: var(--text-secondary); font-size: 13px; margin-bottom: 16px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; margin: 0 0 24px; }
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 36rem), 1fr));
  gap: 24px;
  align-items: start;
  margin: 0 0 24px;
}
.card-grid > .card { margin: 0; }
.tags { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
.tag { display: inline-block; border: 1px solid var(--border); border-radius: 4px; padding: 2px 8px; font-size: 13px; line-height: 1.4; }
.severity { font-weight: 600; border-radius: 4px; padding: 0 4px; }
.tag.severity { padding: 2px 8px; border-color: currentcolor; }
.tag.warning { color: var(--medium-text); background: var(--medium-surface); border-color: currentcolor; font-weight: 600; }
a { color: var(--link); text-decoration: underline; text-underline-offset: 2px; }
a:hover { text-decoration-thickness: 2px; }
a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
.mark { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--mark-text); background: var(--mark-surface); border: 1px solid currentcolor; border-radius: 4px; padding: 0 6px; }
.mark svg { width: 12px; height: 12px; flex: none; }
ul.rules { margin: 0 0 8px; padding-left: 20px; }
pre { margin: 0 0 16px; padding: 8px 12px; background: var(--code-surface); border-radius: 4px; overflow-x: auto; }
pre code { padding: 0; background: none; }
dl.legend { margin: 0 0 8px; }
ul.gap-list { margin: 0; padding-left: 20px; }
.severity-critical { color: var(--critical-text); background: var(--critical-surface); }
.severity-high { color: var(--high-text); background: var(--high-surface); }
.severity-medium { color: var(--medium-text); background: var(--medium-surface); }
.severity-low { color: var(--low-text); background: var(--low-surface); }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; }
dt { color: var(--text-secondary); font-size: 13px; padding-top: 1px; }
dd { margin: 0; overflow-wrap: anywhere; }
ul.guide-list { margin: 4px 0 0; padding-left: 20px; }
.class-block { margin: 0 0 12px; }
details.group { background: var(--surface); border: 1px solid var(--control-border); border-radius: 8px; margin: 0; }
summary { cursor: pointer; border-radius: 8px; }
details.group > summary { padding: 12px 16px; }
summary:hover { background: var(--code-surface); }
summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.title { font-weight: 600; }
.card > .guide:last-child { margin-bottom: 0; }
details.group[open] > summary { border-bottom: 1px solid var(--control-border); border-radius: 8px 8px 0 0; }
details.category { margin: 0 0 8px; }
details.category > summary { border-radius: 4px; padding: 2px 4px; margin-inline-start: -4px; }
details.category > summary > h3 { display: inline; margin: 0; }
.category-panel { margin: 4px 0 12px; padding: 8px 12px; border-inline-start: 3px solid var(--text-secondary); background: var(--code-surface); border-radius: 0 4px 4px 0; }
.category-panel > p { margin: 0 0 4px; }
.category-panel a { white-space: nowrap; }
.category-panel > p:last-child { margin-bottom: 0; }
.details-body { padding: 12px 16px 16px; }
.details-body > .card-grid:last-child { margin-bottom: 0; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.table-wrap {
  position: relative;
  overflow-x: auto;
  background:
    linear-gradient(to right, var(--surface) 30%, transparent) left / 40px 100% no-repeat local,
    linear-gradient(to left, var(--surface) 30%, transparent) right / 40px 100% no-repeat local,
    linear-gradient(to right, var(--control-border), transparent) left / 12px 100% no-repeat scroll,
    linear-gradient(to left, var(--control-border), transparent) right / 12px 100% no-repeat scroll;
}
.table-wrap:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: start; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid var(--border); }
th { color: var(--text-secondary); font-weight: 600; font-size: 13px; }
th[scope="row"] { color: var(--text); font-size: 14px; }
th[scope="row"], td .location { white-space: nowrap; }
/* Chromium breaks at a <wbr> even under nowrap, so a location in a cell hides its breaks. */
td .location wbr { display: none; }
.cell { max-width: var(--cell-measure); min-width: min-content; }
.card:target { outline: 2px solid var(--focus); outline-offset: 2px; background: var(--code-surface); }
.card:target, tr:target { scroll-margin-top: 16px; }
tr:target > :is(th, td) { background: var(--code-surface); }
:is(.card, tr):target code { background: var(--surface); }
tr:target > :first-child { box-shadow: inset 3px 0 0 var(--focus); }
@media (max-width: 600px) {
  dl { grid-template-columns: 1fr; gap: 2px; }
  dd { margin-bottom: 8px; }
  /* A stacked table does not scroll sideways, and its shadow layers draw a stray line at its top. */
  .table-wrap { background: none; }
  .table-wrap :is(table, thead, tbody, tr, th, td) { display: block; }
  .table-wrap thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .table-wrap tr { padding: 8px 0; border-bottom: 1px solid var(--border); }
  .table-wrap tbody tr:last-child { padding-bottom: 0; border-bottom: 0; }
  .table-wrap tr:target { padding: 8px 8px 8px 11px; background: var(--code-surface); box-shadow: inset 3px 0 0 var(--focus); }
  .table-wrap tr:target > :is(th, td) { background: none; box-shadow: none; }
  .table-wrap :is(th, td) { padding: 2px 0; border-bottom: 0; }
  .table-wrap td::before { content: attr(data-label) / ""; display: block; color: var(--text-secondary); font-size: 13px; }
}
`;

/** The page's icon, a shield, inline so that the page stays one file. */
export const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M8 1 2 3.5V8c0 3.3 2.6 6 6 7 3.4-1 6-3.7 6-7V3.5Z' fill='%23b86e00'/%3E%3C/svg%3E";

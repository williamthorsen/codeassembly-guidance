import { renderTokenDeclarations } from './tokens.ts';

const EFFECT_HUES = ['blocks', 'slows', 'confuses', 'polish'] as const;

/**
 * The rules of the report's components, which both pages and the prototype drawer share: base text, tags,
 * definitions, and controls. They are scoped under `.ur-root` or to their own classes, so that they work inside a
 * shadow root.
 */
export const COMPONENT_STYLES = `.ur-root { color: var(--ur-text); font: 15px/1.55 var(--ur-body); }
.ur-root *, .ur-root *::before { box-sizing: border-box; }
.ur-root h1, .ur-root h2, .ur-root h3 { font-weight: 600; margin: 0; text-wrap: balance; }
.ur-root h1 { font-size: 26px; line-height: 1.2; }
.ur-root h2 { font-size: 19px; line-height: 1.3; }
.ur-root h3 { font-size: 15px; line-height: 1.4; }
.ur-root p { margin: 0; }
.ur-root a { color: var(--ur-accent); text-decoration: underline; text-underline-offset: 2px; }
.ur-root code {
  font: 13px/1.4 var(--ur-mono); background: var(--ur-code); padding: 1px 5px; border-radius: 4px;
  overflow-wrap: anywhere;
}
.ur-muted { color: var(--ur-muted); font-size: 13.5px; }
.ur-root [hidden] { display: none !important; }
.ur-root :is(button, summary, select, a, [tabindex]):focus-visible { outline: 2px solid var(--ur-accent); outline-offset: 2px; }

/* -- Tags -- */
/* An effect is a square chip with its fill; a state (a status or an outcome) has the same shape, a paler fill and
   border, a lighter weight, and an icon. */
.ur-tag {
  display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; font-weight: 600; line-height: 1.4;
  padding: 2px 7px; border-radius: 2px; border: 1px solid currentcolor; white-space: nowrap;
  color: var(--ur-muted); background: var(--ur-surface);
}
${EFFECT_HUES.map((hue) => `.ur-effect-${hue} { color: var(--ur-${hue}-text); background: var(--ur-${hue}-fill); }`).join('\n')}
.ur-status-fixed { color: var(--ur-fixed-text); background: var(--ur-fixed-fill); }
.ur-status-prototyped { color: var(--ur-prototyped-text); background: var(--ur-prototyped-fill); }
.ur-status-planned { color: var(--ur-text); }
.ur-status-declined { background: var(--ur-code); }
.ur-outcome-failed { color: var(--ur-blocks-text); background: var(--ur-blocks-fill); }
.ur-outcome-friction { color: var(--ur-slows-text); background: var(--ur-slows-fill); }
.ur-outcome-completed { color: var(--ur-fixed-text); background: var(--ur-fixed-fill); }
.ur-state {
  padding: 2px 8px 2px 6px; font-weight: 500; border-color: color-mix(in srgb, currentcolor 45%, var(--ur-surface));
}
.ur-state.ur-status-fixed, .ur-state.ur-outcome-completed {
  background: color-mix(in srgb, var(--ur-fixed-fill) 45%, var(--ur-surface));
}
.ur-state.ur-status-prototyped { background: color-mix(in srgb, var(--ur-prototyped-fill) 45%, var(--ur-surface)); }
.ur-state.ur-outcome-failed { background: color-mix(in srgb, var(--ur-blocks-fill) 45%, var(--ur-surface)); }
.ur-state.ur-outcome-friction { background: color-mix(in srgb, var(--ur-slows-fill) 45%, var(--ur-surface)); }
.ur-icon {
  width: 14px; height: 14px; fill: none; stroke: currentcolor; stroke-width: 1.8; stroke-linecap: round;
  stroke-linejoin: round; flex: none;
}

/* -- Definitions -- */
.ur-definitions { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; margin: 0; }
.ur-definitions dt { color: var(--ur-muted); font-size: 13px; padding-top: 2px; }
.ur-definitions dd { margin: 0; }
.ur-definitions > div { display: contents; }
/* Blocks: each term sits above its definition, and the blocks fill the width side by side. */
.ur-blocks { grid-template-columns: repeat(auto-fit, minmax(min(19rem, 100%), 1fr)); gap: 12px 28px; }
.ur-blocks > div { display: flex; flex-direction: column; gap: 2px; }
/* Flow: running text splits into columns of a readable width once its container is wide enough. */
.ur-flow { columns: 30rem; column-gap: 40px; }
.ur-list.ur-flow { display: block; }
.ur-list.ur-flow li { break-inside: avoid; margin-bottom: 6px; }
.ur-legend dt { padding-top: 0; }
.ur-legend dd { font-size: 14px; }

/* -- Controls -- */
.ur-button, .ur-select {
  font: 500 13.5px/1.3 var(--ur-body); color: var(--ur-text); background: var(--ur-surface);
  border: 1px solid var(--ur-muted); border-radius: 6px; cursor: pointer;
}
.ur-button { padding: 6px 11px; display: inline-flex; align-items: center; gap: 6px; }
.ur-select { padding: 6px 8px; }
.ur-button:hover, .ur-select:hover { background: var(--ur-accent-soft); }
.ur-button[aria-pressed='true'] {
  border-color: var(--ur-accent); box-shadow: inset 0 0 0 1px var(--ur-accent); background: var(--ur-accent-soft);
  font-weight: 600;
}
/* A pressed button's ring thickens on hover, because its fill already matches the hover fill. */
.ur-button[aria-pressed='true']:hover { box-shadow: inset 0 0 0 2px var(--ur-accent); }
/* An effect filter has a pale fill of its effect at rest, and the full fill on hover and when it is on. */
${EFFECT_HUES.map(
  (hue) => `.ur-filter-${hue} {
  color: var(--ur-${hue}-text); border-color: color-mix(in srgb, var(--ur-${hue}-text) 55%, var(--ur-surface));
  background: color-mix(in srgb, var(--ur-${hue}-fill) 40%, var(--ur-surface));
}
.ur-filter-${hue}:hover { background: var(--ur-${hue}-fill); }
.ur-filter-${hue}[aria-pressed='true'] {
  background: var(--ur-${hue}-fill); border-color: var(--ur-${hue}-text); box-shadow: inset 0 0 0 1px var(--ur-${hue}-text);
}
.ur-filter-${hue}[aria-pressed='true']:hover { box-shadow: inset 0 0 0 2px var(--ur-${hue}-text); }`,
).join('\n')}
.ur-control { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ur-control > label { color: var(--ur-muted); font-size: 13px; }
.ur-root summary { cursor: pointer; border-radius: 4px; }
.ur-root summary:hover { color: var(--ur-accent); }
.ur-list { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
.ur-paths { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
`;

/** The tokens of both themes on the document's root. */
export const TOKEN_STYLES: string = renderThemeTokens(':root');

/** The rules that every report page shares: base, the components, and page layout. */
export const SHARED_STYLES = `
/* -- Base -- */
body { margin: 0; background: var(--ur-page); }
${COMPONENT_STYLES}
/* -- Page layout -- */
main { padding: 24px clamp(16px, 2.5vw, 40px) 64px; display: flex; flex-direction: column; gap: 36px; }
section, header { display: flex; flex-direction: column; gap: 12px; }
.head-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; }
.meta { display: flex; flex-wrap: wrap; gap: 8px 28px; margin: 0; }
.meta div { display: flex; flex-direction: column; }
.meta dt { color: var(--ur-muted); font-size: 12.5px; }
.meta dd { margin: 0; }
.stats {
  display: flex; flex-wrap: wrap; gap: 14px 0; background: var(--ur-surface); border: 1px solid var(--ur-line);
  border-radius: 8px; padding: 14px 0; overflow: hidden;
}
.stat {
  flex: 1 1 auto; padding: 0 20px; display: flex; flex-direction: column; gap: 8px;
  border-left: 1px solid var(--ur-line); margin-left: -1px;
}
.stat strong { font-size: 24px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
.stat .label { color: var(--ur-muted); font-size: 13px; margin-left: 6px; }
.stat .tags { display: flex; flex-wrap: wrap; gap: 6px; }
.box { background: var(--ur-surface); border: 1px solid var(--ur-line); border-radius: 8px; padding: 14px 18px; }
.columns {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(26rem, 100%), 1fr)); gap: 36px 24px;
  align-items: start;
}
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; }

`;

const DETAILED_FINDINGS_STYLES = `/* -- Findings -- */
.findings-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
.findings-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.legend {
  background: var(--ur-surface); border: 1px solid var(--ur-line); border-radius: 8px; padding: 14px 16px;
  display: flex; flex-direction: column; gap: 14px;
}
.legend > div { display: flex; flex-direction: column; gap: 8px; }
@media (min-width: 1200px) {
  .findings-layout[data-legend] { grid-template-columns: minmax(0, 1fr) 21rem; }
  .legend { position: sticky; top: 16px; order: 2; }
}
.toolbar .end { margin-left: auto; display: flex; align-items: center; gap: 14px; }

`;

/** The rules of a report page's tables. */
export const TABLE_STYLES = `/* -- Tables -- */
.wrap { overflow-x: auto; background: var(--ur-surface); border: 1px solid var(--ur-line); border-radius: 8px; }
table { border-collapse: collapse; width: 100%; font-size: 14.5px; }
th, td { text-align: start; vertical-align: top; padding: 9px 12px; border-bottom: 1px solid var(--ur-line); }
tbody:last-child tr:last-child > * { border-bottom: 0; }
thead th { font-size: 12.5px; font-weight: 600; color: var(--ur-muted); white-space: nowrap; }
tbody th[scope='row'] { font-weight: 500; white-space: nowrap; font-variant-numeric: tabular-nums; }
td.num, th.num { text-align: end; font-variant-numeric: tabular-nums; }
td.ids { color: var(--ur-muted); font-variant-numeric: tabular-nums; }
td.nowrap { white-space: nowrap; }
table.findings { min-width: 46rem; }
table.findings td.finding { width: 100%; }
tr.group th .ur-tag { vertical-align: middle; }
tr.group th { background: var(--ur-page); font-size: 14px; font-weight: 600; padding-top: 14px; }
tr.group .ur-muted { font-weight: 400; margin-left: 8px; }
tr:target > * { background: var(--ur-accent-soft); }
td.finding summary { font-weight: 500; }
td.finding .ur-definitions { margin: 12px 0 6px; }
/* The last block of a finding's detail takes the rest of its row, so that the row has no hole. */
td.finding .ur-blocks > div:last-child { grid-column: auto / -1; }
.history { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.history li { display: flex; flex-direction: column; gap: 4px; }
.history .stage { color: var(--ur-muted); font-size: 12.5px; }
.cell-stack { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
`;

/** The client page's own print rules: Each card, finding, row, and stat stays on one page. */
const CLIENT_PRINT_RULES = `  .wrap { overflow: visible; }
  .columns, .change-grid { grid-template-columns: 1fr; }
  .columns { gap: 22px; }
  .change, .found li, tr, .stat { break-inside: avoid; }`;

const CLIENT_STYLES = `
/* -- Client report -- */
/* The summary's text and its counts share the width: The counts take what the text leaves. */
.summary { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px 28px; align-items: center; }
@media (min-width: 1100px) { .summary { grid-template-columns: minmax(0, 62ch) minmax(0, 1fr); } }
.toolbar .end { margin-left: auto; font-size: 13.5px; }
.stack { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.ur-root h4 { margin: 0 0 4px; font-size: 12.5px; font-weight: 600; color: var(--ur-muted); }
/* Change cards sit two to a row once the page is wide enough, and inside each card the findings and the change sit
   side by side once the card is wide enough. */
.change-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(46rem, 100%), 1fr)); gap: 14px; }
.change { container-type: inline-size; display: flex; flex-direction: column; gap: 14px; }
.change-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.change h3 { text-wrap: wrap; }
.sides { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px 32px; }
@container (min-width: 40rem) { .sides { grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); } }
.found { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.found li { padding: 8px 0; border-top: 1px solid var(--ur-line); }
.found li:first-child { border-top: 0; padding-top: 2px; }
.found-head { display: grid; grid-template-columns: 2.4rem 5.4rem 1fr; justify-items: start; gap: 8px; align-items: start; }
.found-head .id { color: var(--ur-muted); font-weight: 500; font-variant-numeric: tabular-nums; }
.found .ur-definitions { margin: 8px 0 2px 2.9rem; }
.box.stack p + p { margin-top: 2px; }

`;

/**
 * The detailed report page's stylesheet. The page fills the width of a wide screen, and only running text has a
 * line-length cap, set through columns.
 */
export const DETAILED_PAGE_STYLES: string = [
  TOKEN_STYLES,
  `${SHARED_STYLES}${DETAILED_FINDINGS_STYLES}${TABLE_STYLES}`,
].join('\n');

/** The client report page's stylesheet, with the print form that produces its PDF. */
export const CLIENT_PAGE_STYLES: string = [
  TOKEN_STYLES,
  `${SHARED_STYLES}${TABLE_STYLES}${CLIENT_STYLES}${renderPrintStyles(CLIENT_PRINT_RULES)}`,
].join('\n');

/**
 * Renders the print form of a report page, which is its PDF: It takes the light theme in either theme, hides the
 * controls, keeps a heading with what follows it, and then applies the page's own rules.
 */
export function renderPrintStyles(rules: string): string {
  return `/* -- Print -- */
@media print {
  @page { margin: 16mm 14mm; }
  :root:root:root { color-scheme: light; ${renderTokenDeclarations('light')} }
  main { padding: 0; gap: 22px; }
  .screen-only { display: none !important; }
  h2, h3 { break-after: avoid; }
  .ur-tag { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
${rules}
}
`;
}

/**
 * Renders the tokens of both themes on a root: the document's `:root`, or a shadow root's `:host`. The theme follows
 * `prefers-color-scheme` unless the root element sets `data-theme`.
 */
export function renderThemeTokens(root: ':root' | ':host'): string {
  return [
    `${root} { ${renderTokenDeclarations('light')} --ur-body: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; --ur-mono: ui-monospace, Menlo, Consolas, monospace; }`,
    `@media (prefers-color-scheme: dark) { ${selectRoot(root, ":not([data-theme='light'])")} { color-scheme: dark; ${renderTokenDeclarations('dark')} } }`,
    `${selectRoot(root, "[data-theme='dark']")} { color-scheme: dark; ${renderTokenDeclarations('dark')} }`,
  ].join('\n');
}

// region | Helpers

/** Returns the selector of a root that meets a condition on its attributes. */
function selectRoot(root: ':root' | ':host', condition: string): string {
  return root === ':root' ? `:root${condition}` : `:host(${condition})`;
}

// endregion | Helpers

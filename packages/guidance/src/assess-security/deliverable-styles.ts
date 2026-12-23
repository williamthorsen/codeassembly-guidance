/** The print stylesheet of a security review's deliverable, `deliverable.html`, and the colours that it sets. */
import { SEVERITIES } from './input-schemas.ts';
import { SEVERITY_COLORS } from './severity-colors.ts';

/** The deliverable's colours other than the severities': one page, one tinted surface, and two text colours. */
export const DELIVERABLE_COLORS = {
  page: '#ffffff',
  surface: '#f3f4f6',
  text: '#1f2328',
  textSecondary: '#57606a',
  border: '#c9ced4',
  link: '#0b5cc5',
} as const;

/** Each text colour with each surface on which the stylesheet sets it; every pair meets 4.5:1. */
export const CONTRAST_PAIRS: ReadonlyArray<{ name: string; text: string; surface: string }> = [
  { name: 'text on the page', text: DELIVERABLE_COLORS.text, surface: DELIVERABLE_COLORS.page },
  { name: 'text on a tinted surface', text: DELIVERABLE_COLORS.text, surface: DELIVERABLE_COLORS.surface },
  { name: 'secondary text on the page', text: DELIVERABLE_COLORS.textSecondary, surface: DELIVERABLE_COLORS.page },
  {
    name: 'secondary text on a tinted surface',
    text: DELIVERABLE_COLORS.textSecondary,
    surface: DELIVERABLE_COLORS.surface,
  },
  { name: 'a link on the page', text: DELIVERABLE_COLORS.link, surface: DELIVERABLE_COLORS.page },
  { name: 'a link on a tinted surface', text: DELIVERABLE_COLORS.link, surface: DELIVERABLE_COLORS.surface },
  ...SEVERITIES.map((severity) => ({ name: `the ${severity} badge`, ...SEVERITY_COLORS[severity] })),
];

/**
 * Builds the stylesheet. Every page's footer states the classification and the page number, through `@page` margin
 * boxes. The executive summary, the summary of findings, and the appendices each start a page, and a finding's
 * metadata block stays on one page.
 */
export function buildDeliverableStyles(classification: string): string {
  const badges = SEVERITIES.map(
    (severity) =>
      `.badge-${severity} { color: ${SEVERITY_COLORS[severity].text}; background: ${SEVERITY_COLORS[severity].surface}; }`,
  ).join('\n');
  return `
@page {
  size: A4;
  margin: 18mm 16mm 20mm;
  @bottom-left { content: "${escapeCssString(classification)}"; font: 12px/1.4 system-ui, sans-serif; color: ${DELIVERABLE_COLORS.textSecondary}; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 12px/1.4 system-ui, sans-serif; color: ${DELIVERABLE_COLORS.textSecondary}; }
}
@page :first {
  @bottom-right { content: none; }
}
* { box-sizing: border-box; }
html { color: ${DELIVERABLE_COLORS.text}; background: ${DELIVERABLE_COLORS.page}; }
body { margin: 0 auto; max-width: 180mm; font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
@media screen { body { padding: 24px 16px; } }
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 8px; }
h2 { font-size: 20px; line-height: 1.3; margin: 0 0 12px; }
h3 { font-size: 16px; margin: 24px 0 8px; break-after: avoid; }
h4 { font-size: 14px; margin: 0 0 8px; break-after: avoid; }
p, ul, ol, table, dl { margin: 0 0 12px; }
ul, ol { padding-left: 20px; }
a { color: ${DELIVERABLE_COLORS.link}; }
code { font: 12px/1.4 ui-monospace, "SF Mono", Menlo, monospace; overflow-wrap: anywhere; }
section { margin-bottom: 24px; }
.cover { break-after: page; }
.cover .system { font-size: 16px; margin-bottom: 24px; }
.cover .marking { font-weight: 700; margin-bottom: 16px; }
#executive-summary, #summary-of-findings, #appendices { break-before: page; }
.secondary { color: ${DELIVERABLE_COLORS.textSecondary}; font-size: 12px; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 6px 8px; border: 1px solid ${DELIVERABLE_COLORS.border}; text-align: start; vertical-align: top; }
thead th, tbody th { background: ${DELIVERABLE_COLORS.surface}; font-weight: 600; }
td.count { text-align: end; }
tr { break-inside: avoid; }
dl.facts { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; }
dl.facts dt { font-weight: 600; }
dl.facts dd { margin: 0; }
dl.facts dd ul { margin: 0; padding: 0; list-style: none; }
.badge { display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 12px; font-weight: 700; text-align: center; }
${badges}
.card { margin-bottom: 16px; padding: 12px; border: 1px solid ${DELIVERABLE_COLORS.border}; border-radius: 4px; }
.card .facts { padding: 8px; background: ${DELIVERABLE_COLORS.surface}; border-radius: 4px; break-inside: avoid; }
.card > :first-child, .theme > :first-child { margin-top: 0; }
.card > :last-child, .theme > :last-child { margin-bottom: 0; }
.theme { margin-bottom: 12px; padding: 8px 12px; border: 1px solid ${DELIVERABLE_COLORS.border}; border-radius: 4px; break-inside: avoid; }
table.matrix td { width: 22%; }
`;
}

// region | Helpers

/** Escapes text for a double-quoted CSS string, on one line, inside a `style` element that a `<` could close. */
function escapeCssString(text: string): string {
  return text
    .replaceAll(/[\n\r\f]+/g, ' ')
    .replaceAll(/["\\]/g, (character) => `\\${character}`)
    .replaceAll('<', String.raw`\3c `);
}

// endregion | Helpers

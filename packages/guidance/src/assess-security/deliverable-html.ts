/** A security review's deliverable, `deliverable.html`: a static, print-styled document without scripts. */
import { escapeHtml } from '../lib/escape-html.ts';
import { renderMarkdown } from '../lib/render-markdown.ts';
import type { SectionContext } from './deliverable-markup.ts';
import { SECTION_RENDERERS } from './deliverable-sections.ts';
import { buildDeliverableStyles } from './deliverable-styles.ts';
import type { ReportResult } from './report.ts';
import type { DocumentFacts } from './report-notes-schemas.ts';
import { listTemplateBlocks, type ReportBlock, type ReportTemplate } from './report-template.ts';

/** What the deliverable is rendered from besides the report. */
export interface DeliverableInputs {
  document: DocumentFacts;
  /** The run's template, which decides the sections that the deliverable includes and supplies its fixed prose. */
  template: ReportTemplate;
  /** The brief's likelihood and impact definitions, as Markdown. */
  severityDefinitions: string;
}

/**
 * Renders the deliverable from the report's client-facing data. A section appears only when the template places its
 * block, in the deliverable's own order and not the template's: the cover, the body, each report-notes section under
 * the heading that the template gives it, then the appendices and the template's disclaimer, when it has one.
 */
export function renderDeliverable(report: ReportResult, inputs: DeliverableInputs): string {
  const { document, template, severityDefinitions } = inputs;
  const placed = new Set(listTemplateBlocks(template));
  const context = { report, document, severityDefinitions };
  const disclaimer = findDisclaimer(template);
  const appendices = [
    ...renderBlocks(APPENDIX_ORDER, placed, context),
    ...(disclaimer === undefined
      ? []
      : [`<section id="disclaimer">\n<h3>${DISCLAIMER_HEADING}</h3>\n${renderMarkdown(disclaimer)}\n</section>`]),
  ];
  const body = [
    ...renderBlocks(BODY_ORDER, placed, context),
    ...report.sections.map(({ key, text }) => {
      const heading = findSectionHeading(template, key);
      return [
        `<section id="section-${escapeHtml(key)}">`,
        ...(heading === undefined ? [] : [`<h2>${escapeHtml(heading)}</h2>`]),
        renderMarkdown(text),
        '</section>',
      ].join('\n');
    }),
    ...(appendices.length === 0
      ? []
      : [`<div id="appendices">\n<h2>Appendices</h2>\n${appendices.join('\n')}\n</div>`]),
  ];
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>Security review report: ${escapeHtml(document.system)}</title>`,
    `<style>${buildDeliverableStyles(document.classification)}</style>`,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// region | Helpers

/** The blocks of the deliverable's appendices, in order. */
const APPENDIX_ORDER: readonly ReportBlock[] = ['scope-and-method', 'limitations', 'severity-scale', 'risk-matrix'];

/** The blocks of the deliverable's body, in order, from the cover. */
const BODY_ORDER: readonly ReportBlock[] = [
  'header',
  'executive-summary',
  'themes',
  'summary-of-findings',
  'detailed-findings',
  'recommendations',
];

/** The heading under which a template states its disclaimer. */
const DISCLAIMER_HEADING = 'Disclaimer';

/** A Markdown heading line, whose first group is its text. */
const HEADING_PATTERN = /^#{1,6}\s+(.+?)\s*$/;

/** Returns the prose under the template's disclaimer heading, up to the next heading, or undefined without one. */
function findDisclaimer(template: ReportTemplate): string | undefined {
  for (const part of template.parts) {
    if (part.kind !== 'text') continue;
    const lines = part.text.split('\n');
    const start = lines.findIndex((line) => HEADING_PATTERN.exec(line)?.[1] === DISCLAIMER_HEADING);
    if (start === -1) continue;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => HEADING_PATTERN.test(line));
    const prose = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
    return prose === '' ? undefined : prose;
  }
  return undefined;
}

/**
 * Returns the heading that the template gives a report-notes section: the last heading of the text before the
 * section's directive, or undefined when the template places the directive without one.
 */
function findSectionHeading(template: ReportTemplate, key: string): string | undefined {
  const index = template.parts.findIndex((part) => part.kind === 'section' && part.key === key);
  const before = template.parts[index - 1];
  if (before?.kind !== 'text') return undefined;
  const lastLine = before.text.split('\n').findLast((line) => line.trim() !== '');
  return lastLine === undefined ? undefined : HEADING_PATTERN.exec(lastLine)?.[1];
}

/** Renders each of the blocks that the template places and the deliverable shows, in the order given. */
function renderBlocks(
  blocks: readonly ReportBlock[],
  placed: ReadonlySet<ReportBlock>,
  context: SectionContext,
): string[] {
  return blocks
    .filter((block) => placed.has(block))
    .map((block) => SECTION_RENDERERS[block]?.(context))
    .filter((section) => section !== undefined);
}

// endregion | Helpers

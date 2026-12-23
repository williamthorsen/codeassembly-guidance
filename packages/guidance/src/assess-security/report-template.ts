/** A security-review report template: the generic template parser, bound to the security report's blocks. */
import * as generic from '../lib/report-template.ts';
import { CommandError } from './command-error.ts';

/** The blocks that a template can place, each filled from the run's data or its report notes. */
export const REPORT_BLOCKS = [
  'header',
  'executive-summary',
  'themes',
  'scope-and-method',
  'limitations',
  'summary-of-findings',
  'detailed-findings',
  'recommendations',
  'severity-scale',
  'risk-matrix',
  'dismissed-leads',
  'untraced-flows',
  'coverage-groups',
  'other-rows',
] as const;

export const TEMPLATE_VARIANTS = ['default', 'interim'] as const;

export type ReportBlock = (typeof REPORT_BLOCKS)[number];

export type ReportTemplate = generic.ReportTemplate<ReportBlock, TemplateVariant>;

export type TemplatePart = generic.TemplatePart<ReportBlock>;

export type TemplateVariant = (typeof TEMPLATE_VARIANTS)[number];

const SPEC: generic.TemplateSpec<ReportBlock, TemplateVariant> = {
  blocks: REPORT_BLOCKS,
  condensable: new Set<ReportBlock>(['detailed-findings', 'limitations', 'scope-and-method', 'severity-scale']),
  variants: TEMPLATE_VARIANTS,
  requireFullAfterCondensed: 'detailed-findings',
  fail: (message) => new CommandError('invalid-input', message),
};

/** Returns the blocks that a template places, in either form, in order of first appearance. */
export function listTemplateBlocks(template: ReportTemplate): ReportBlock[] {
  return generic.listTemplateBlocks(template);
}

/** Returns the keys of a template's section directives, in order. */
export function listTemplateSections(template: ReportTemplate): string[] {
  return generic.listTemplateSections(template);
}

/** Parses a template, refusing anything that the generic parser refuses with `invalid-input`. */
export function parseReportTemplate(content: string, file: string): ReportTemplate {
  return generic.parseReportTemplate(SPEC, content, file);
}

/** Reads and parses a template file, refusing a missing file with `invalid-input`. */
export function readReportTemplate(file: string): ReportTemplate {
  return generic.readReportTemplate(SPEC, file);
}

/** Renders a template, replacing each directive with the text that `fill` returns for it. */
export function renderTemplate(
  template: ReportTemplate,
  fill: (part: Exclude<TemplatePart, { kind: 'text' }>) => string,
): string {
  return generic.renderTemplate(template, fill);
}

/** A report template: Markdown text with block and section directives, which `report` fills from the run. */
import { existsSync, readFileSync } from 'node:fs';

import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { CommandError } from './command-error.ts';

/** The blocks that a template can place, each filled from the run's data or its report notes. */
export const REPORT_BLOCKS = [
  'header',
  'executive-summary',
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

/** The blocks that have a condensed form. */
const CONDENSABLE_BLOCKS: ReadonlySet<ReportBlock> = new Set([
  'detailed-findings',
  'limitations',
  'scope-and-method',
  'severity-scale',
]);

const DIRECTIVE_PREFIX = '<!-- report:';

const TemplateFrontmatterSchema = z.strictObject({ variant: z.enum(TEMPLATE_VARIANTS) });

export type ReportBlock = (typeof REPORT_BLOCKS)[number];

/** One part of a template: verbatim text, a block, or a section that a report-notes entry fills. */
export type TemplatePart =
  | { kind: 'text'; text: string }
  | { kind: 'block'; block: ReportBlock; condensed: boolean }
  | { kind: 'section'; key: string };

/** A parsed template: its variant, from its frontmatter, and its parts in order. */
export interface ReportTemplate {
  file: string;
  variant: TemplateVariant;
  parts: TemplatePart[];
}

export type TemplateVariant = (typeof TEMPLATE_VARIANTS)[number];

/** Returns the blocks that a template places, in either form, in order of first appearance. */
export function listTemplateBlocks(template: ReportTemplate): ReportBlock[] {
  const blocks = template.parts.filter((part) => part.kind === 'block').map((part) => part.block);
  return [...new Set(blocks)];
}

/** Returns the keys of a template's section directives, in order. */
export function listTemplateSections(template: ReportTemplate): string[] {
  return template.parts.filter((part) => part.kind === 'section').map((part) => part.key);
}

/**
 * Parses a template. Every line that starts with `<!-- report:` is a directive: `{block}`, `{block} condensed`, or
 * `section {key}`. A malformed directive, an unknown block, `condensed` on a block without a condensed form, a block or
 * a section key placed twice, a condensed `detailed-findings` without a full one after it, and frontmatter with any
 * key but `variant` are `invalid-input`. A template without frontmatter is the default variant.
 */
export function parseReportTemplate(content: string, file: string): ReportTemplate {
  const { variant, body } = splitFrontmatter(content, file);
  const parts: TemplatePart[] = [];
  let text: string[] = [];
  for (const line of body.split('\n')) {
    if (!line.trimStart().startsWith(DIRECTIVE_PREFIX)) {
      text.push(line);
      continue;
    }
    if (text.length > 0) parts.push({ kind: 'text', text: text.join('\n') });
    text = [];
    parts.push(parseDirective(line.trim(), file));
  }
  if (text.length > 0) parts.push({ kind: 'text', text: text.join('\n') });
  checkPlacement(parts, file);
  return { file, variant, parts };
}

/** Reads and parses a template file, refusing a missing file with `invalid-input`. */
export function readReportTemplate(file: string): ReportTemplate {
  if (!existsSync(file)) throw new CommandError('invalid-input', `the report template ${file} does not exist`);
  return parseReportTemplate(readFileSync(file, 'utf8'), file);
}

/** Renders a template, replacing each directive with the text that `fill` returns for it. */
export function renderTemplate(
  template: ReportTemplate,
  fill: (part: Exclude<TemplatePart, { kind: 'text' }>) => string,
): string {
  const rendered = template.parts.map((part) => (part.kind === 'text' ? part.text : fill(part))).join('\n');
  return `${rendered.trimEnd()}\n`;
}

// region | Helpers

/**
 * Refuses a block placed twice in one form, a section key placed twice, and a condensed `detailed-findings` that a
 * full one does not follow, because its pointers name the full entries.
 */
function checkPlacement(parts: readonly TemplatePart[], file: string): void {
  const placed = new Set<string>();
  for (const part of parts) {
    if (part.kind === 'text') continue;
    const name = part.kind === 'section' ? `section ${part.key}` : `${part.block}${part.condensed ? ' condensed' : ''}`;
    if (placed.has(name)) throw new CommandError('invalid-input', `${file} places "${name}" twice`);
    placed.add(name);
  }
  const condensed = parts.findIndex((part) => isDetailedFindings(part, true));
  if (condensed !== -1 && parts.slice(condensed + 1).every((part) => !isDetailedFindings(part, false))) {
    throw new CommandError(
      'invalid-input',
      `${file} places "detailed-findings condensed" without a full "detailed-findings" after it`,
    );
  }
}

/** Returns whether a part is `detailed-findings` in the given form. */
function isDetailedFindings(part: TemplatePart, condensed: boolean): boolean {
  return part.kind === 'block' && part.block === 'detailed-findings' && part.condensed === condensed;
}

/** Parses one directive line. */
function parseDirective(line: string, file: string): Exclude<TemplatePart, { kind: 'text' }> {
  const match = /^<!-- report:([a-z-]+)(?: (\S+))? -->$/.exec(line);
  if (match === null) throw new CommandError('invalid-input', `${file} has a malformed directive: ${line}`);
  const [, name = '', argument] = match;
  if (name === 'section') {
    if (argument === undefined || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(argument)) {
      throw new CommandError('invalid-input', `${file}: a section directive needs a kebab-case key: ${line}`);
    }
    return { kind: 'section', key: argument };
  }
  const block = REPORT_BLOCKS.find((candidate) => candidate === name);
  if (block === undefined) throw new CommandError('invalid-input', `${file} names an unknown block "${name}"`);
  if (argument !== undefined && argument !== 'condensed') {
    throw new CommandError('invalid-input', `${file}: "${block}" takes only "condensed", got "${argument}"`);
  }
  const condensed = argument === 'condensed';
  if (condensed && !CONDENSABLE_BLOCKS.has(block)) {
    throw new CommandError('invalid-input', `${file}: "${block}" has no condensed form`);
  }
  return { kind: 'block', block, condensed };
}

/** Splits a template into its variant and its body, refusing frontmatter that is not one `variant` key. */
function splitFrontmatter(content: string, file: string): { variant: TemplateVariant; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) return { variant: 'default', body: content };
  const parsed = TemplateFrontmatterSchema.safeParse(parseYaml(match[1] ?? '') ?? {});
  if (!parsed.success) {
    throw new CommandError('invalid-input', `${file}: the frontmatter takes one key, variant (default or interim)`);
  }
  return { variant: parsed.data.variant, body: content.slice(match[0].length).replace(/^\n+/, '') };
}

// endregion | Helpers

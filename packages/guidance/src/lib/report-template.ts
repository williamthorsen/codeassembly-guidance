/**
 * A report template: Markdown text with block and section directives, which a helper's `report` command fills from
 * its run. Each helper supplies a spec that names its blocks, their condensed forms, and its variants.
 */
import { existsSync, readFileSync } from 'node:fs';

import { parse as parseYaml } from 'yaml';

const DIRECTIVE_PREFIX = '<!-- report:';

/** What a helper's templates may contain, and how a parse failure is reported. */
export interface TemplateSpec<Block extends string, Variant extends string> {
  blocks: readonly Block[];
  /** The blocks that may be placed as `{block} condensed`. */
  condensable: ReadonlySet<Block>;
  /** The variants that the frontmatter may name; the first is the variant of a template without frontmatter. */
  variants: readonly [Variant, ...Variant[]];
  /** The block whose condensed form must be followed by its full form, because its pointers name the full entries. */
  requireFullAfterCondensed: Block | null;
  fail: (message: string) => Error;
}

/** One part of a template: verbatim text, a block, or a section that a report-notes entry fills. */
export type TemplatePart<Block extends string> =
  | { kind: 'text'; text: string }
  | { kind: 'block'; block: Block; condensed: boolean }
  | { kind: 'section'; key: string };

/** A parsed template: its variant, from its frontmatter, and its parts in order. */
export interface ReportTemplate<Block extends string, Variant extends string> {
  file: string;
  variant: Variant;
  parts: Array<TemplatePart<Block>>;
}

/** Returns the blocks that a template places, in either form, in order of first appearance. */
export function listTemplateBlocks<Block extends string>(template: ReportTemplate<Block, string>): Block[] {
  const blocks = template.parts.filter((part) => part.kind === 'block').map((part) => part.block);
  return [...new Set(blocks)];
}

/** Returns the keys of a template's section directives, in order. */
export function listTemplateSections(template: ReportTemplate<string, string>): string[] {
  return template.parts.filter((part) => part.kind === 'section').map((part) => part.key);
}

/**
 * Parses a template. Every line that starts with `<!-- report:` is a directive: `{block}`, `{block} condensed`, or
 * `section {key}`. A malformed directive, an unknown block, `condensed` on a block without a condensed form, a block or
 * a section key placed twice, a condensed `requireFullAfterCondensed` block without its full form after it, and
 * frontmatter with any key but `variant` fail through the spec.
 */
export function parseReportTemplate<Block extends string, Variant extends string>(
  spec: TemplateSpec<Block, Variant>,
  content: string,
  file: string,
): ReportTemplate<Block, Variant> {
  const { variant, body } = splitFrontmatter(spec, content, file);
  const parts: Array<TemplatePart<Block>> = [];
  let text: string[] = [];
  for (const line of body.split('\n')) {
    if (!line.trimStart().startsWith(DIRECTIVE_PREFIX)) {
      text.push(line);
      continue;
    }
    if (text.length > 0) parts.push({ kind: 'text', text: text.join('\n') });
    text = [];
    parts.push(parseDirective(spec, line.trim(), file));
  }
  if (text.length > 0) parts.push({ kind: 'text', text: text.join('\n') });
  checkPlacement(spec, parts, file);
  return { file, variant, parts };
}

/** Reads and parses a template file, failing through the spec on a missing file. */
export function readReportTemplate<Block extends string, Variant extends string>(
  spec: TemplateSpec<Block, Variant>,
  file: string,
): ReportTemplate<Block, Variant> {
  if (!existsSync(file)) throw spec.fail(`the report template ${file} does not exist`);
  return parseReportTemplate(spec, readFileSync(file, 'utf8'), file);
}

/** Renders a template, replacing each directive with the text that `fill` returns for it. */
export function renderTemplate<Block extends string>(
  template: ReportTemplate<Block, string>,
  fill: (part: Exclude<TemplatePart<Block>, { kind: 'text' }>) => string,
): string {
  const rendered = template.parts.map((part) => (part.kind === 'text' ? part.text : fill(part))).join('\n');
  return `${rendered.trimEnd()}\n`;
}

// region | Helpers

/** Refuses a block placed twice in one form, a section key placed twice, and a condensed form without its full one. */
function checkPlacement<Block extends string>(
  spec: TemplateSpec<Block, string>,
  parts: ReadonlyArray<TemplatePart<Block>>,
  file: string,
): void {
  const placed = new Set<string>();
  for (const part of parts) {
    if (part.kind === 'text') continue;
    const name = part.kind === 'section' ? `section ${part.key}` : `${part.block}${part.condensed ? ' condensed' : ''}`;
    if (placed.has(name)) throw spec.fail(`${file} places "${name}" twice`);
    placed.add(name);
  }
  const required = spec.requireFullAfterCondensed;
  if (required === null) return;
  const condensed = parts.findIndex((part) => isBlock(part, required, true));
  if (condensed !== -1 && parts.slice(condensed + 1).every((part) => !isBlock(part, required, false))) {
    throw spec.fail(`${file} places "${required} condensed" without a full "${required}" after it`);
  }
}

/** Returns whether a part places the given block in the given form. */
function isBlock<Block extends string>(part: TemplatePart<Block>, block: Block, condensed: boolean): boolean {
  return part.kind === 'block' && part.block === block && part.condensed === condensed;
}

/** Parses one directive line. */
function parseDirective<Block extends string>(
  spec: TemplateSpec<Block, string>,
  line: string,
  file: string,
): Exclude<TemplatePart<Block>, { kind: 'text' }> {
  const match = /^<!-- report:([a-z-]+)(?: (\S+))? -->$/.exec(line);
  if (match === null) throw spec.fail(`${file} has a malformed directive: ${line}`);
  const [, name = '', argument] = match;
  if (name === 'section') {
    if (argument === undefined || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(argument)) {
      throw spec.fail(`${file}: a section directive needs a kebab-case key: ${line}`);
    }
    return { kind: 'section', key: argument };
  }
  const block = spec.blocks.find((candidate) => candidate === name);
  if (block === undefined) throw spec.fail(`${file} names an unknown block "${name}"`);
  if (argument !== undefined && argument !== 'condensed') {
    throw spec.fail(`${file}: "${block}" takes only "condensed", got "${argument}"`);
  }
  const condensed = argument === 'condensed';
  if (condensed && !spec.condensable.has(block)) throw spec.fail(`${file}: "${block}" has no condensed form`);
  return { kind: 'block', block, condensed };
}

/** Splits a template into its variant and its body, refusing frontmatter that is not one `variant` key. */
function splitFrontmatter<Variant extends string>(
  spec: TemplateSpec<string, Variant>,
  content: string,
  file: string,
): { variant: Variant; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) return { variant: spec.variants[0], body: content };
  const parsed: unknown = parseYaml(match[1] ?? '') ?? {};
  const variant = readVariant(spec, parsed);
  if (variant === undefined) {
    throw spec.fail(`${file}: the frontmatter takes one key, variant (${spec.variants.join(' or ')})`);
  }
  return { variant, body: content.slice(match[0].length).replace(/^\n+/, '') };
}

/** Returns the variant that frontmatter names, or undefined when it has another key or an unknown value. */
function readVariant<Variant extends string>(
  spec: TemplateSpec<string, Variant>,
  frontmatter: unknown,
): Variant | undefined {
  if (typeof frontmatter !== 'object' || frontmatter === null || Array.isArray(frontmatter)) return undefined;
  const entries = Object.entries(frontmatter);
  if (entries.length !== 1 || entries[0]?.[0] !== 'variant') return undefined;
  const value: unknown = entries[0][1];
  return spec.variants.find((candidate) => candidate === value);
}

// endregion | Helpers

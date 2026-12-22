/**
 * A lens file of the security-review brief, read for its standard and the details of its entries: the contract is the
 * brief's "Lens files" section.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { parse } from 'yaml';
import { z } from 'zod';

import { CommandError } from './command-error.ts';
import type { NamedLensReport } from './lens-reports.ts';

/** One entry of a lens: a category headed `## {prefix}{NN}: {name}`. */
export interface LensEntry {
  name: string;
  lookFor: string;
  cwes: number[];
  /** The entry's own `**Source:**` line, which names the part of the standard from which it is drawn. */
  source: string | null;
}

/** A lens file's standard, edition, label, and source URLs, with each entry by ID. */
export interface LensFile {
  standard: string;
  edition: string;
  /** The text with which a finding's label starts. */
  label: string;
  sources: string[];
  entries: ReadonlyMap<string, LensEntry>;
}

const LensFrontmatterSchema = z.looseObject({
  standard: z.string().min(1),
  edition: z.string().min(1),
  label: z.string().min(1),
  source: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
});

/** Parses a lens file, refusing one without frontmatter, a standard, an edition, a label, a `source`, or entries. */
export function parseLensFile(content: string): LensFile {
  const match = /^---\n(?<frontmatter>[\s\S]*?)\n---\n(?<body>[\s\S]*)$/.exec(content);
  const frontmatter = match?.groups?.['frontmatter'];
  const body = match?.groups?.['body'];
  if (frontmatter === undefined || body === undefined) throw new Error('the file does not open with frontmatter');
  const parsed = LensFrontmatterSchema.safeParse(parse(frontmatter));
  if (!parsed.success) throw new Error('the frontmatter lacks a `standard`, an `edition`, a `label`, or a `source`');
  const { standard, edition, label, source } = parsed.data;
  const entries = new Map<string, LensEntry>();
  for (const section of body.split(/^(?=## )/m)) {
    const heading = /^## (?<id>[A-Z]+\d{2}): (?<name>\S.*)$/m.exec(section);
    const id = heading?.groups?.['id'];
    const name = heading?.groups?.['name'];
    if (!section.startsWith('## ') || id === undefined || name === undefined) continue;
    const lookFor = readField(section, 'Look for');
    if (lookFor === null) throw new Error(`entry ${id} lacks **Look for:**`);
    const cwes = readField(section, 'CWEs') ?? '';
    entries.set(id, {
      name: name.trim(),
      lookFor,
      cwes: cwes
        .matchAll(/CWE-(?<number>\d+)/g)
        .map((cwe) => Number(cwe.groups?.['number'] ?? NaN))
        .toArray(),
      source: readField(section, 'Source'),
    });
  }
  if (entries.size === 0) throw new Error('the file does not contain any entry');
  return { standard, edition, label, sources: typeof source === 'string' ? [source] : source, entries };
}

/**
 * What names a lens file: a lens report, by its name, a finding that `match` carried, by its ID, or a finding that the
 * reviewer added, by its row ID.
 */
export type LensSource = { report: string } | { finding: string } | { added: string };

/**
 * Describes what names a lens file, as `the lens report app`, `the carried finding M02`, or `the added finding M05`.
 */
export function describeLensSource(source: LensSource): string {
  if ('report' in source) return `the lens report ${source.report}`;
  return 'finding' in source ? `the carried finding ${source.finding}` : `the added finding ${source.added}`;
}

/**
 * Returns the references that a finding under a lens entry cites: the lens's sources, then the entry's CWEs, each as
 * `CWE-{n}`.
 */
export function listReferences(lens: LensFile, entry: LensEntry): string[] {
  return [...lens.sources, ...entry.cwes.map((cwe) => `CWE-${cwe}`)];
}

/**
 * Reads and parses one lens file. A relative path resolves against the brief's directory, as the brief's "Lens files"
 * section states. `missing-lens` names a file that cannot be read and the source that names it, and `invalid-input` a
 * file that does not parse.
 */
export function readLensFile(lensPath: string, source: LensSource, briefDir: string): LensFile {
  const file = path.resolve(briefDir, lensPath);
  const namedBy = describeLensSource(source);
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    throw new CommandError(
      'missing-lens',
      `cannot read the lens file ${file}, which ${namedBy} names; if the library has moved, rerun the stage that wrote it`,
      { path: file, ...source },
    );
  }
  try {
    return parseLensFile(content);
  } catch (error) {
    throw new CommandError('invalid-input', `the lens file ${file}, named by ${namedBy}: ${describeError(error)}`);
  }
}

/** Reads each lens file once, keyed by its path as its source records it, per `readLensFile`. */
export function readLensFiles(paths: ReadonlyMap<string, LensSource>, briefDir: string): Map<string, LensFile> {
  return new Map(paths.entries().map(([lensPath, source]) => [lensPath, readLensFile(lensPath, source, briefDir)]));
}

/**
 * Reads the lens file that each lens report names, and each of `others`, such as a carried or an added finding's lens,
 * per `readLensFile`.
 */
export function readLenses(
  reports: readonly NamedLensReport[],
  briefDir: string,
  others: ReadonlyArray<{ lens: string; source: LensSource }> = [],
): Map<string, LensFile> {
  const paths = new Map<string, LensSource>();
  for (const { name, report } of reports) {
    if (!paths.has(report.lens.path)) paths.set(report.lens.path, { report: name });
  }
  for (const { lens, source } of others) {
    if (!paths.has(lens)) paths.set(lens, source);
  }
  return readLensFiles(paths, briefDir);
}

// region | Helpers

/** Returns the text of an entry's `**{label}:**` paragraph, or null when the entry lacks it. */
function readField(section: string, label: string): string | null {
  const paragraph = section.split(/\n\s*\n/).find((part) => part.trimStart().startsWith(`**${label}:**`));
  if (paragraph === undefined) return null;
  const text = paragraph
    .trim()
    .slice(`**${label}:**`.length)
    .replaceAll(/\s*\n\s*/g, ' ')
    .trim();
  return text === '' ? null : text;
}

// endregion | Helpers

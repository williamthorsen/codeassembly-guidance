/** The parts of a lens file that the report cites: the standard, its sources, and each entry's name and CWEs. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { CommandError } from './command-error.ts';
import type { NamedLensReport } from './lens-reports.ts';

/** A lens file's standard, edition, label, and source URLs, with each entry's name and CWE IDs by entry ID. */
export interface LensEntries {
  standard: string;
  edition: string;
  /** The text with which a finding's label starts. */
  label: string;
  sources: string[];
  entries: Map<string, { name: string; cwes: string[] }>;
}

const LensFrontmatterSchema = z.looseObject({
  standard: z.string().min(1),
  edition: z.string().min(1),
  label: z.string().min(1),
  source: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
});

/**
 * Reads the lens file that each lens report names, and each of `otherPaths`, such as a carried item's lens, once per
 * path, resolving a relative path against the brief's directory, which contains `lenses/`.
 */
export function readLenses(
  reports: readonly NamedLensReport[],
  briefDir: string,
  otherPaths: readonly string[] = [],
): Map<string, LensEntries> {
  const lenses = new Map<string, LensEntries>();
  for (const lensPath of [...reports.map(({ report }) => report.lens.path), ...otherPaths]) {
    if (!lenses.has(lensPath)) lenses.set(lensPath, readLensEntries(path.resolve(briefDir, lensPath)));
  }
  return lenses;
}

/**
 * Reads a lens file into its standard, edition, label, sources, and entries, taking each entry from its
 * `## {ID}: {name}` heading and its `**CWEs:**` line. A missing file, and a file without frontmatter or entries, are
 * `invalid-input`.
 */
export function readLensEntries(file: string): LensEntries {
  if (!existsSync(file)) throw new CommandError('invalid-input', `the lens file ${file} does not exist`);
  const content = readFileSync(file, 'utf8');
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) throw new CommandError('invalid-input', `the lens file ${file} has no frontmatter`);
  const parsed = LensFrontmatterSchema.safeParse(parseYaml(match[1] ?? ''));
  if (!parsed.success) {
    throw new CommandError('invalid-input', `the lens file ${file} lacks a standard, an edition, a label, or a source`);
  }
  const entries = parseEntries(content.slice(match[0].length));
  if (entries.size === 0) throw new CommandError('invalid-input', `the lens file ${file} has no entries`);
  const { standard, edition, label, source } = parsed.data;
  return { standard, edition, label, sources: typeof source === 'string' ? [source] : source, entries };
}

// region | Helpers

/** Parses each `## {ID}: {name}` entry of a lens body, with the CWE IDs of its `**CWEs:**` line. */
function parseEntries(body: string): Map<string, { name: string; cwes: string[] }> {
  const entries = new Map<string, { name: string; cwes: string[] }>();
  let current: { name: string; cwes: string[] } | undefined;
  for (const line of body.split('\n')) {
    const heading = /^## ([A-Z]+\d+): (.+)$/.exec(line);
    if (heading !== null) {
      current = { name: (heading[2] ?? '').trim(), cwes: [] };
      entries.set(heading[1] ?? '', current);
      continue;
    }
    const cwes = /^\*\*CWEs:\*\*\s+(.+)$/.exec(line);
    if (cwes !== null && current !== undefined) {
      current.cwes = (cwes[1] ?? '')
        .split(',')
        .map((cwe) => cwe.trim())
        .filter((cwe) => cwe !== '');
    }
  }
  return entries;
}

// endregion | Helpers

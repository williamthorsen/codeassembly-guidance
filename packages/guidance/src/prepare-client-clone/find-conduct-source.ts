/**
 * Finds the content source that provides the conduct collection among the sources of the developer's own
 * `codeassembly` declarations, so that the clone's local declaration can name it: A project declaration does not
 * inherit the user's sources.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parse } from 'yaml';

import { isRecord } from '../lib/type-guards.ts';
import { CONDUCT_COLLECTION } from './merge-local-files.ts';

/** A content source, with its path resolved to an absolute one. */
export interface ContentSource {
  name: string;
  path: string;
}

/** The user declarations that may declare sources, the machine-local one first so that its entry takes precedence. */
export const USER_DECLARATIONS: readonly string[] = ['.agents/codeassembly.local.yaml', '.agents/codeassembly.yaml'];

/** Returns the first user source whose content root contains the conduct collection, or undefined when none does. */
export function findConductSource(home: string): ContentSource | undefined {
  const sources = USER_DECLARATIONS.flatMap((declaration) => readSources(home, path.join(home, declaration)));
  const seen = new Set<string>();
  for (const source of sources) {
    if (seen.has(source.name)) continue;
    seen.add(source.name);
    if (existsSync(path.join(source.path, 'collections', `${CONDUCT_COLLECTION}.md`))) {
      return source;
    }
  }
  return;
}

// region | Helpers

/** Returns whether a `sources` entry has a string `name` and `path`. */
function isDeclaredSource(value: unknown): value is ContentSource {
  return isRecord(value) && typeof value['name'] === 'string' && typeof value['path'] === 'string';
}

/** Reads the `sources` of one declaration, resolving `~` against `home` and a relative path against its directory. */
function readSources(home: string, file: string): ContentSource[] {
  if (!existsSync(file)) return [];
  let value: unknown;
  try {
    value = parse(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  const sources = isRecord(value) ? value['sources'] : undefined;
  if (!Array.isArray(sources)) return [];
  return sources
    .filter((source: unknown): source is ContentSource => isDeclaredSource(source))
    .map((source) => ({ name: source.name, path: resolveSourcePath(home, path.dirname(file), source.path) }));
}

/** Resolves a source path, expanding `~` against `home` and a relative path against `dir`. */
function resolveSourcePath(home: string, dir: string, sourcePath: string): string {
  if (sourcePath === '~' || sourcePath.startsWith('~/')) {
    return path.join(home, sourcePath.slice(1));
  }
  return path.resolve(dir, sourcePath);
}

// endregion | Helpers

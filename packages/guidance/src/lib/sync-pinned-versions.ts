import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { isRecord } from './type-guards.ts';

/** A declared package whose pin cannot be rewritten because its spec is not an exact version. */
export interface PinError {
  packageName: string;
  spec: string;
}

/** The result of rewriting the pins in one text. */
export interface PinRewrite {
  text: string;
  errors: PinError[];
}

/** One Markdown file whose pins differ from the declared versions, or that pins a package it cannot resolve. */
export interface PinnedFileResult {
  filePath: string;
  text: string;
  isStale: boolean;
  errors: PinError[];
}

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;
const SEMVER_SOURCE = String.raw`\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]*[0-9A-Za-z-])?(?:\+[0-9A-Za-z.-]*[0-9A-Za-z-])?`;
const EXACT_VERSION = new RegExp(`^${SEMVER_SOURCE}$`);

/** Rewrites each `<package>@<version>` in the Markdown files under `contentDir` to the version declared for it. */
export async function syncPinnedVersions(
  contentDir: string,
  declared: ReadonlyMap<string, string>,
): Promise<PinnedFileResult[]> {
  const results: PinnedFileResult[] = [];
  const filePaths = await listMarkdownFiles(contentDir);
  for (const filePath of filePaths) {
    const original = await readFile(filePath, 'utf8');
    const { text, errors } = rewritePinnedVersions(original, declared);
    if (text !== original || errors.length > 0) {
      results.push({ filePath, text, isStale: text !== original, errors });
    }
  }
  return results;
}

/** Reads the spec of every dependency that a parsed `package.json` declares, keyed by package name. */
export function readDeclaredSpecs(manifest: unknown): Map<string, string> {
  const specs = new Map<string, string>();
  if (!isRecord(manifest)) {
    return specs;
  }
  for (const field of DEPENDENCY_FIELDS) {
    const entries = manifest[field];
    if (!isRecord(entries)) {
      continue;
    }
    for (const [name, spec] of Object.entries(entries)) {
      if (typeof spec === 'string') {
        specs.set(name, spec);
      }
    }
  }
  return specs;
}

/** Rewrites each pin of a declared package in `text` to its declared version; a non-exact spec yields an error. */
export function rewritePinnedVersions(text: string, declared: ReadonlyMap<string, string>): PinRewrite {
  if (declared.size === 0) {
    return { text, errors: [] };
  }
  const names = declared
    .keys()
    .toArray()
    .toSorted((a, b) => b.length - a.length)
    .map(escapeRegExp);
  const pattern = new RegExp(String.raw`(?<![\w/-])(${names.join('|')})@(${SEMVER_SOURCE})(?![0-9A-Za-z])`, 'g');
  const errors: PinError[] = [];
  const rewritten = text.replaceAll(pattern, (match, packageName: string) => {
    const spec = declared.get(packageName) ?? '';
    if (!EXACT_VERSION.test(spec)) {
      if (errors.every((error) => error.packageName !== packageName)) {
        errors.push({ packageName, spec });
      }
      return match;
    }
    return `${packageName}@${spec}`;
  });
  return { text: rewritten, errors };
}

// region | Helpers

/** Escapes the characters of `value` that a regular expression treats as syntax. */
function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** Returns the paths of the Markdown files under `dir`, sorted. */
async function listMarkdownFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .toSorted();
}

// endregion | Helpers

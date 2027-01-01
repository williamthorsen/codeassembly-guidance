/**
 * Reads the versions that the rulebooks deployed in a harness declare now, for comparison with the versions that a
 * record stores.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parseRulebookMarkers } from './rulebooks.ts';

/**
 * Returns each rulebook slug that `{harnessDir}/CLAUDE.md` or a `{harnessDir}/skills/*\/SKILL.md` marks, with its
 * declared version or null. The first version found for a slug wins.
 */
export function readCurrentRulebookVersions(harnessDir: string): Map<string, string | null> {
  const files = [path.join(harnessDir, 'CLAUDE.md')];
  const skillsDir = path.join(harnessDir, 'skills');
  for (const entry of readDirectoryNames(skillsDir)) files.push(path.join(skillsDir, entry, 'SKILL.md'));
  const versions = new Map<string, string | null>();
  for (const file of files) {
    const text = readOptionalText(file);
    if (text === undefined) continue;
    for (const { slug, version } of parseRulebookMarkers(text)) if (!versions.has(slug)) versions.set(slug, version);
  }
  return versions;
}

// region | Helpers

/** Returns the sorted entry names of a directory, or none when it cannot be read. */
function readDirectoryNames(dir: string): string[] {
  try {
    return readdirSync(dir).toSorted();
  } catch {
    return [];
  }
}

/** Returns a file's text, or undefined when it cannot be read. */
function readOptionalText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

// endregion | Helpers

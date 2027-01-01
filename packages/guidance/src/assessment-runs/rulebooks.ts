/**
 * Reads the rulebooks that a deployed guidance file contains, from the markers that name each rulebook's slug and its
 * declared version. Ambient and hook delivery name the slug as `rulebook:{slug}`, and skill delivery as
 * `codeassembly-rulebook:{slug}`.
 */
import type { RulebookVersion } from './schema.ts';

const SLUG_LINE = /^<!-- (?:codeassembly-)?rulebook:([a-z0-9-]+) -->$/;
const VERSION_LINE = /^<!-- rulebook-version: (.+) -->$/;

/** Returns each rulebook that `text` names, with the version on the line below its slug line, or null without one. */
export function parseRulebookMarkers(text: string): RulebookVersion[] {
  const lines = text.split(/\r?\n/);
  const rulebooks: RulebookVersion[] = [];
  for (const [index, line] of lines.entries()) {
    const slug = SLUG_LINE.exec(line.trim())?.[1];
    if (slug === undefined) continue;
    const version = VERSION_LINE.exec(lines[index + 1]?.trim() ?? '')?.[1];
    rulebooks.push({ slug, version: version ?? null });
  }
  return rulebooks;
}

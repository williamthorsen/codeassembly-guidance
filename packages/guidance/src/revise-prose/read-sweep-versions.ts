/**
 * Reads the units and the versioned rules that the deployed skill document declares through its markers, as step 1 of
 * the skill defines them, so that a caller without an agent computes the same sweep versions.
 */
import type { NamedRule, ParsedArgs } from './types.ts';

/** The unit whose version the `unit-version` marker declares, and whose rule shares its name and version. */
const PLAIN_SPEECH = 'plain-speech';

const UNIT_VERSION = /^<!-- unit-version: plain-speech ([1-9]\d*) -->$/;
const RULE_MARKER = /^<!-- rule: ([a-z][a-z0-9-]*) ([1-9]\d*) -->$/;
const RULEBOOK_OPEN = /^<!-- rulebook:([a-z0-9-]+) -->$/;
const RULEBOOK_VERSION = /^<!-- rulebook-version: (\S+) -->$/;
const RULEBOOK_CLOSE = /^<!-- \/rulebook:([a-z0-9-]+) -->$/;

/**
 * Returns the units and the versioned rules that `text` declares. A marker counts only on a line of its own, so that
 * prose quoting a marker declares nothing. A rulebook block is a unit only when a version line follows its opening
 * line; a rule marker outside every block belongs to `plain-speech` once that unit is declared. A marker without a
 * sweep version, and every rule of a block that is not a unit, is left out, because nothing records it.
 */
export function readSweepVersions(text: string): Pick<ParsedArgs, 'rules' | 'units'> {
  const units = new Map<string, string>();
  const rules: NamedRule[] = [];
  // The block that the current line is in: its slug, and whether it is a unit. Null outside every block.
  let block: { slug: string; isUnit: boolean } | null = null;
  let previous = '';

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const opened = RULEBOOK_OPEN.exec(line);
    if (opened?.[1] !== undefined) {
      block = { slug: opened[1], isUnit: false };
    } else if (RULEBOOK_CLOSE.test(line)) {
      block = null;
    } else if (block !== null && !block.isUnit && RULEBOOK_OPEN.test(previous)) {
      const version = RULEBOOK_VERSION.exec(line)?.[1];
      if (version !== undefined) {
        block.isUnit = true;
        units.set(block.slug, version);
      }
    }

    const plainSpeech = UNIT_VERSION.exec(line)?.[1];
    if (plainSpeech !== undefined && block === null) {
      units.set(PLAIN_SPEECH, plainSpeech);
      rules.push({ rule: PLAIN_SPEECH, unit: PLAIN_SPEECH, version: plainSpeech });
    }

    const marker = RULE_MARKER.exec(line);
    if (marker?.[1] !== undefined && marker[2] !== undefined) {
      const unit = resolveMarkerUnit(block, units);
      if (unit !== undefined) rules.push({ rule: marker[1], unit, version: marker[2] });
    }
    previous = line;
  }

  return { units, rules };
}

// region | Helpers

/** Names the unit of a rule marker: the block's slug when it is a unit, or `plain-speech` outside every block. */
function resolveMarkerUnit(
  block: { slug: string; isUnit: boolean } | null,
  units: ReadonlyMap<string, string>,
): string | undefined {
  if (block !== null) return block.isUnit ? block.slug : undefined;
  return units.has(PLAIN_SPEECH) ? PLAIN_SPEECH : undefined;
}

// endregion | Helpers

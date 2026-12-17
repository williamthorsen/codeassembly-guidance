import { readFile } from 'node:fs/promises';

import { CANONICAL_TAXONOMY, type CanonicalTaxonomy } from '@williamthorsen/change-grammar';

import { isMissingFile } from './type-guards.ts';

/** Whether a committed work-type-list partial matches what the build writes. */
export type WorkTypeListPartialState = 'current' | 'missing' | 'stale';

// The taxonomy names its tiers without describing them, so each tier that it declares needs a line here.
const TIER_DESCRIPTIONS: Readonly<Record<string, string>> = {
  internal: 'Not consumer-facing.',
  process: 'Tooling and supporting work.',
  public: 'Consumer-facing.',
};

/**
 * Renders the partial that states the work types: one heading per tier, in the taxonomy's tier order, and one bullet
 * per type, with its emoji and label, marking the types that admit the breaking marker. Throws on a tier that does not
 * have a description.
 */
export function buildWorkTypeListPartial(taxonomy: CanonicalTaxonomy = CANONICAL_TAXONOMY): string {
  const lines = [
    'Each type belongs to one tier. The parentheses after a type name its emoji and label, which head its group in a list of outcomes, and mark it **`!` allowed** when it takes the breaking marker `!` after the type, as in `feat!`, for a change that breaks consumers; every other type never takes the marker.',
  ];
  for (const tier of taxonomy.tiers) {
    const description = TIER_DESCRIPTIONS[tier];
    if (description === undefined) {
      throw new Error(`Tier "${tier}" does not have a description in build-work-type-list-partial.ts.`);
    }
    lines.push('', `### ${capitalize(tier)} tier`, '', description, '');
    for (const entry of taxonomy.types) {
      if (entry.tier !== tier) continue;
      const marker = entry.breakingPolicy === 'optional' ? ', **`!` allowed**' : '';
      lines.push(`- \`${entry.key}\` (${entry.emoji} ${entry.label}${marker}): ${entry.description}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/** Compares the file at `filePath` byte for byte with the partial that the build writes. */
export async function checkWorkTypeListPartial(
  filePath: string,
  content: string = buildWorkTypeListPartial(),
): Promise<WorkTypeListPartialState> {
  let existing: string;
  try {
    existing = await readFile(filePath, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) {
      return 'missing';
    }
    throw error;
  }
  return existing === content ? 'current' : 'stale';
}

// region | Helpers

/** Uppercases the first character of `text`. */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// endregion | Helpers

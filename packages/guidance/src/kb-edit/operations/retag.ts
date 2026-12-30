import type { AliasMap } from '@williamthorsen/kb';
import type { AssertionChanges } from '@williamthorsen/kb/store';
import { canonicalize } from '@williamthorsen/kb/tags';

import { dedupeInOrder } from '../../kb-shared/note-helpers.ts';

/**
 * Returns the change that replaces the tag list, canonicalizing each entry through the supplied alias map and
 * deduplicating in first-occurrence order. An empty list is a valid result. Does **not** bump `updatedAt`: Retagging
 * reorganizes how a record is found, not what it asserts.
 *
 * Canonicalization can collapse distinct inputs onto the same canonical, so dedupe runs after canonicalize.
 */
export function retag(
  tags: readonly string[],
  aliases: AliasMap,
): { changes: AssertionChanges; originalTags: string[]; canonicalTags: string[] } {
  const originalTags = [...tags];
  const canonicalTags = dedupeInOrder(originalTags.map((tag) => canonicalize(tag, aliases)));
  return { changes: { tags: canonicalTags }, originalTags, canonicalTags };
}

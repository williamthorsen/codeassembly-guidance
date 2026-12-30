import type { AliasMap } from '@williamthorsen/kb';
import type { KbObservation } from '@williamthorsen/kb/store';
import { canonicalize } from '@williamthorsen/kb/tags';

import { dedupeInOrder } from '../../kb-shared/note-helpers.ts';

/**
 * Replaces an observation's tag list, canonicalizing each entry through the alias map and dropping duplicates. An empty
 * list clears the tags.
 */
export function retag(record: KbObservation, tags: readonly string[], aliases: AliasMap): KbObservation {
  return { ...record, tags: dedupeInOrder(tags.map((tag) => canonicalize(tag, aliases))) };
}

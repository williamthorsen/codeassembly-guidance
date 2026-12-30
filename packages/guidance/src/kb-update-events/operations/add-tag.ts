import type { AliasMap } from '@williamthorsen/kb';
import type { KbObservation } from '@williamthorsen/kb/store';
import { canonicalize } from '@williamthorsen/kb/tags';

import { dedupeInOrder } from '../../kb-shared/note-helpers.ts';

/**
 * Appends tags to an observation's tag list, canonicalizing each added tag through the alias map and keeping the
 * existing tags verbatim. Returns the input record itself when every added tag is already present, so that the caller
 * can skip the write.
 */
export function addTag(record: KbObservation, tags: readonly string[], aliases: AliasMap): KbObservation {
  const existing = new Set(record.tags);
  const added = dedupeInOrder(tags.map((tag) => canonicalize(tag, aliases))).filter((tag) => !existing.has(tag));
  if (added.length === 0) {
    return record;
  }
  return { ...record, tags: [...record.tags, ...added] };
}

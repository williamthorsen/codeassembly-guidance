import type { AliasMap } from '@williamthorsen/kb';
import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { NewAssertion } from '@williamthorsen/kb/store';
import { canonicalize } from '@williamthorsen/kb/tags';

import { dedupeInOrder, formatUtcTimestamp } from '../kb-shared/note-helpers.ts';
import { parseAssertionSources } from '../kb-shared/parse-assertion-sources.ts';
import type { PreparedNote, WriteArgs } from './types.ts';

/**
 * Composes a born-verified assertion from parsed CLI args for a store of `layout`, stamping `createdAt`, `updatedAt`,
 * and `verifiedAt` from one second-precision UTC instant.
 */
export function prepareNote(input: {
  args: WriteArgs;
  aliases: AliasMap;
  now: Date;
  body: string;
  layout: StoreLayout;
}): PreparedNote {
  const { args, aliases, now, body, layout } = input;

  const originalTags = [...args.tags];
  // Canonicalization can collapse distinct inputs (`node.js`, `node`) onto the same canonical (`nodejs`). Keep the
  // original list intact for the audit trail and deduplicate the written tag list in first-occurrence order so that
  // the note doesn't contain `['nodejs', 'nodejs']`.
  const canonicalTags = dedupeInOrder(originalTags.map((tag) => canonicalize(tag, aliases)));
  const today = formatUtcTimestamp(now);
  const sources = parseAssertionSources(args.sources, layout);

  const record: NewAssertion = {
    title: args.title,
    createdAt: today,
    updatedAt: today,
    verifiedAt: today,
    tags: canonicalTags,
    addressedBy: [],
    ...(sources.length > 0 && { sources }),
    extra: args.diataxis === null ? {} : { diataxis: args.diataxis },
    body,
  };

  return { record, originalTags, canonicalTags };
}

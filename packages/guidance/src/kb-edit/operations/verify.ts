import type { AssertionChanges } from '@williamthorsen/kb/store';

import { formatUtcTimestamp } from '../../kb-shared/note-helpers.ts';

/**
 * Returns the change that sets `verifiedAt` to `now` (UTC). Does **not** bump `updatedAt`: Re-verification is a
 * curatorial event, not a content edit.
 */
export function verify(now: Date): AssertionChanges {
  return { verifiedAt: formatUtcTimestamp(now) };
}

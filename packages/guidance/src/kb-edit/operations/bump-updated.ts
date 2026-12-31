import type { AssertionChanges } from '@williamthorsen/kb/store';

import { formatUtcTimestamp } from '../../kb-shared/note-helpers.ts';

/** Returns the change that sets `updatedAt` to `now` (UTC). */
export function bumpUpdated(now: Date): AssertionChanges {
  return { updatedAt: formatUtcTimestamp(now) };
}

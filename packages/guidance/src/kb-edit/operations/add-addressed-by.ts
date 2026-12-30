import type { AssertionChanges, KbStoredAssertion } from '@williamthorsen/kb/store';

import { dedupeInOrder, formatUtcTimestamp } from '../../kb-shared/note-helpers.ts';

/**
 * Returns the change that appends references to a record's `addressedBy` list, de-duplicating in first-occurrence
 * order, and bumps `updatedAt`.
 */
export function addAddressedBy(record: KbStoredAssertion, references: readonly string[], now: Date): AssertionChanges {
  return {
    updatedAt: formatUtcTimestamp(now),
    addressedBy: dedupeInOrder([...record.addressedBy, ...references]),
  };
}

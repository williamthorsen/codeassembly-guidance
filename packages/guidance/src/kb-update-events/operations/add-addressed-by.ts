import type { KbObservation } from '@williamthorsen/kb/store';

import { dedupeInOrder } from '../../kb-shared/note-helpers.ts';

/** Appends references to an observation's `addressedBy` list, dropping duplicates. */
export function addAddressedBy(record: KbObservation, references: readonly string[]): KbObservation {
  return { ...record, addressedBy: dedupeInOrder([...record.addressedBy, ...references]) };
}

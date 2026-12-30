/** The length of a ULID, which ends a memex reference and a memex record's file stem. */
const ULID_LENGTH = 26;

/**
 * Returns the ULID that ends a memex reference, `[<slug>--]<ULID>`, written bare or as a `[[…]]` link, or a memex
 * record's file stem.
 */
export function extractMemexReferenceId(reference: string): string {
  const trimmed = reference.trim();
  const target = trimmed.startsWith('[[') && trimmed.endsWith(']]') ? trimmed.slice(2, -2) : trimmed;
  return target.slice(-ULID_LENGTH);
}

/** The kinds of file whose schema `schema` prints and against which `validate` checks a file. */
import { INPUT_KINDS } from './input-schemas.ts';
import { JournalEntrySchema } from './journal-schemas.ts';
import { QueueFileSchema } from './schemas.ts';

/**
 * The files that the review's agents and the reviewer write, and those that the helper writes: `queue.json`, and one
 * line of `journal.jsonl`.
 */
export const FILE_KINDS = { ...INPUT_KINDS, 'journal-entry': JournalEntrySchema, queue: QueueFileSchema } as const;

export type FileKind = keyof typeof FILE_KINDS;

/** Returns the file kind that `value` names, or undefined. */
export function findFileKind(value: string): FileKind | undefined {
  return Object.keys(FILE_KINDS).find((kind): kind is FileKind => kind === value);
}

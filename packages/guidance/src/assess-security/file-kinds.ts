/** The kinds of file whose schema `schema` prints and against which `validate` checks a file. */
import { INPUT_KINDS } from './input-kinds.ts';
import { JournalEntrySchema } from './journal-schemas.ts';
import { AdditionsFileSchema, MatchFileSchema } from './merge-schemas.ts';
import { QueueFileSchema } from './queue-schemas.ts';
import { RecordInputSchema, StoredRecordSchema } from './records-schemas.ts';

/**
 * The files that the review's agents and the reviewer write, among them an `additions` for `add --file`, a `match` for
 * `match --file`, and a `record` for `record --file`, and those that the helper writes: `queue.json`, one line of
 * `journal.jsonl`, and one line of `records.jsonl`.
 */
export const FILE_KINDS = {
  ...INPUT_KINDS,
  additions: AdditionsFileSchema,
  'journal-entry': JournalEntrySchema,
  match: MatchFileSchema,
  queue: QueueFileSchema,
  record: RecordInputSchema,
  'stored-record': StoredRecordSchema,
} as const;

export type FileKind = keyof typeof FILE_KINDS;

/** Returns the file kind that `value` names, or undefined. */
export function findFileKind(value: string): FileKind | undefined {
  return Object.keys(FILE_KINDS).find((kind): kind is FileKind => kind === value);
}

/** The run states and the command action from which the journal's entries are derived, and the drafts' builders. */
import type { DeriveEntries, EntryDraft, EntryDraftOf } from '@williamthorsen/readout-journal';

import { findOpenStage } from './journal.ts';
import type { JournalEvents } from './journal-schemas.ts';
import type { QueueFile } from './queue-schemas.ts';
import type { RunRecord } from './run-record-schemas.ts';
import type { ScanResult, StageNumber } from './schemas.ts';

/** The state of a run from which the journal's entries are derived. */
export interface RunSnapshot {
  record: RunRecord;
  queue: QueueFile | undefined;
  dismissedResults: readonly DismissedResult[];
  /** The number of lines in the run's `records.jsonl`, or 0 when the run does not have the file. */
  recordCount: number;
}

/** A saved result whose disposition is `dismissed`, with the run-directory-relative results file that contains it. */
export interface DismissedResult {
  result: ScanResult;
  resultsFile: string;
}

/** The command that changed the run, with its flags and its run directory, from which the derivations read files. */
export interface CommandAction {
  command: string;
  flags: ReadonlyMap<string, readonly string[]>;
  runDir: string;
}

export type CommandDerivation = DeriveEntries<RunSnapshot, CommandAction, JournalEvents>;

export type Draft = EntryDraft<JournalEvents>;

/** Builds a draft of one event type. */
export function buildDraft<K extends keyof JournalEvents>(
  type: K,
  subjects: readonly string[],
  data: JournalEvents[K],
): EntryDraftOf<JournalEvents, K> {
  return { type, subjects, data };
}

/** Returns the stage that is open in the snapshot. */
export function findStage(snapshot: RunSnapshot): StageNumber | null {
  return findOpenStage(snapshot.record);
}

/** Returns a saved result's location as a subject, or none when the result does not name a file. */
export function listLocations(result: ScanResult): string[] {
  return result.file === null ? [] : [locate(result.file, result.startLine)];
}

/** Returns a location as `file:line`, or the file alone without a line. */
export function locate(file: string, line: number | null): string {
  return line === null ? file : `${file}:${line}`;
}

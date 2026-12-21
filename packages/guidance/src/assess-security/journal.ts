/** The run's journal: `journal.jsonl`, the record of what the run did, and `journal.md`, rendered from it. */
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createJournal, type DeriveEntries, withJournal } from '@williamthorsen/readout-journal';

import { CommandError } from './command-error.ts';
import { renderJournal } from './journal-markdown.ts';
import { JournalEntrySchema, type JournalEvents, type RunJournalEntry } from './journal-schemas.ts';
import type { RunRecord } from './run-record-schemas.ts';
import { STAGE_NUMBERS, type StageNumber } from './schemas.ts';

/** The journal's record, one entry per line, inside the run directory. */
export const JOURNAL_FILE = 'journal.jsonl';

/** The journal's sentences, rendered from the record after each append. */
export const JOURNAL_MARKDOWN_FILE = 'journal.md';

/**
 * Appends the entries that `derive` finds in one transition of the run, numbered after the recorded ones and stamped
 * with `at`, then renders `journal.md` from the whole record. Returns the entries appended.
 */
export function appendTransition<S, A>(
  runDir: string,
  transition: { before: S; action: A; after: S; at: Date },
  derive: DeriveEntries<S, A, JournalEvents>,
): RunJournalEntry[] {
  const recordedEntries = readJournal(runDir);
  const reduce = withJournal<S, A, JournalEvents>(() => transition.after, derive);
  const nextState = reduce(createJournal(transition.before, recordedEntries), {
    action: transition.action,
    at: transition.at.getTime(),
  });
  const appendedEntries = nextState.journal.slice(recordedEntries.length);
  if (appendedEntries.length === 0) return [];
  appendFileSync(
    path.join(runDir, JOURNAL_FILE),
    appendedEntries.map((entry) => `${JSON.stringify(entry)}\n`).join(''),
    'utf8',
  );
  const markdownFile = path.join(runDir, JOURNAL_MARKDOWN_FILE);
  // Write through a temporary file so that an interrupted write never leaves a truncated page.
  const temporaryFile = `${markdownFile}.tmp`;
  writeFileSync(temporaryFile, renderJournal(nextState.journal), 'utf8');
  renameSync(temporaryFile, markdownFile);
  return appendedEntries;
}

/**
 * Returns the stage that is open in the run record: the highest-numbered stage with a start and without an end, or
 * null.
 */
export function findOpenStage(record: RunRecord): StageNumber | null {
  const openStages = Object.entries(record.stages)
    .filter(([, times]) => times.start !== undefined && times.end === undefined)
    .map(([stage]) => stage)
    .toSorted();
  const lastOpenStage = openStages.at(-1);
  return STAGE_NUMBERS.find((stage) => stage === lastOpenStage) ?? null;
}

/** Returns the recorded entries of the run's journal, or none when the run does not have a journal. */
export function readJournal(runDir: string): RunJournalEntry[] {
  const file = path.join(runDir, JOURNAL_FILE);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line, index) => parseLine(line, `${file}:${index + 1}`));
}

// region | Helpers

/** Parses one line of the record, refusing a line that is not JSON or not an entry. */
function parseLine(line: string, location: string): RunJournalEntry {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    throw new CommandError('invalid-journal', `${location} is not JSON`);
  }
  const parseResult = JournalEntrySchema.safeParse(json);
  if (!parseResult.success) {
    const issues = parseResult.error.issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`);
    throw new CommandError('invalid-journal', `${location}: ${issues.join('; ')}`);
  }
  return parseResult.data;
}

// endregion | Helpers

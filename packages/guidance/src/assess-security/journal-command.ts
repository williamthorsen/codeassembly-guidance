/** Journals the helper's commands: the entries that a run-writing command derives, and the agent's own entries. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { checkNote, countCharacters } from './check-note.ts';
import type { CommandContext, CommandResult } from './cli.ts';
import { CommandError } from './command-error.ts';
import { type ParsedFlags, readRequired } from './flags.ts';
import { appendTransition, findOpenStage } from './journal.ts';
import { JOURNALED_COMMANDS, takeSnapshot } from './journal-derive.ts';
import { AGENT_EVENT_TYPES, type AgentEventType } from './journal-schemas.ts';
import { RUN_RECORD_FILE } from './run-record.ts';
import type { StageNumber } from './schemas.ts';

/** The longest note that an agent's entry takes. */
const MAX_NOTE_CHARACTERS = 500;

/**
 * Appends one of the agent's own actions to the journal: a ruling, a notice sent or withdrawn, a notice to the client,
 * or a correction, with its subjects and a note that `checkNote` has cleared.
 */
export function runJournalCommand(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const typeText = readRequired(flags, 'type');
  const type = AGENT_EVENT_TYPES.find((candidate) => candidate === typeText);
  if (type === undefined) {
    throw new CommandError('invalid-args', `--type expects one of ${AGENT_EVENT_TYPES.join(', ')}, got "${typeText}"`);
  }
  const note = readRequired(flags, 'note').trim();
  if (note === '' || countCharacters(note) > MAX_NOTE_CHARACTERS) {
    throw new CommandError('invalid-args', `--note must have 1 to ${MAX_NOTE_CHARACTERS} characters`);
  }
  const subjects = flags.get('subject') ?? [];
  const malformedSubject = subjects.find((subject) => !/^\S{1,200}$/.test(subject));
  if (malformedSubject !== undefined) {
    throw new CommandError(
      'invalid-args',
      `--subject expects an ID or file:line without spaces, got "${malformedSubject}"`,
    );
  }
  if (!existsSync(path.join(runDir, RUN_RECORD_FILE))) {
    throw new CommandError('invalid-args', `${runDir} does not contain a run record`);
  }
  const snapshot = takeSnapshot(runDir);
  const checks = checkNote(note, runDir, snapshot.record);
  const stage = findOpenStage(snapshot.record);
  const [entry] = appendTransition(
    runDir,
    { before: snapshot, action: type, after: snapshot, at: context.now() },
    () => [draftAgentEntry(type, subjects, { stage, note })],
  );
  if (entry === undefined) throw new CommandError('journal-failed', 'the journal did not record the entry');
  return { ok: true, id: entry.id, at: entry.at, stage, type, checks };
}

/**
 * Runs a command's handler, and for a command that changes the run, appends to the journal the entries derived from
 * the run's state before and after it. A failed command appends nothing.
 */
export function runJournaled(
  command: string,
  handler: (flags: ParsedFlags, context: CommandContext) => CommandResult,
  flags: ParsedFlags,
  context: CommandContext,
): CommandResult {
  const derive = Object.hasOwn(JOURNALED_COMMANDS, command) ? JOURNALED_COMMANDS[command] : undefined;
  if (derive === undefined) return handler(flags, context);
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const before = takeSnapshot(runDir);
  const result = handler(flags, context);
  if (!result.ok) return result;
  try {
    const after = takeSnapshot(runDir);
    appendTransition(runDir, { before, action: { command, flags, runDir }, after, at: context.now() }, derive);
  } catch (error) {
    return {
      ok: false,
      error: 'journal-failed',
      message: `${command} applied its change, but the journal lacks its entries: ${describeError(error)}`,
    };
  }
  return result;
}

// region | Helpers

/** Builds the draft of an agent's entry, one case per type so that each draft keeps its literal type. */
function draftAgentEntry(
  type: AgentEventType,
  subjects: readonly string[],
  data: { stage: StageNumber | null; note: string },
) {
  switch (type) {
    case 'client-notified':
      return { type, subjects, data };
    case 'correction':
      return { type, subjects, data };
    case 'notice-sent':
      return { type, subjects, data };
    case 'notice-withdrawn':
      return { type, subjects, data };
    case 'ruling':
      return { type, subjects, data };
  }
}

// endregion | Helpers

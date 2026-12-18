/** Journals the helper's commands: the entries that a run-writing command derives, and the agent's own entries. */
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import type { CommandContext, CommandResult } from './cli.ts';
import { type ParsedFlags, readRequired } from './flags.ts';
import { appendTransition } from './journal.ts';
import { JOURNALED_COMMANDS, takeSnapshot } from './journal-derive.ts';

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

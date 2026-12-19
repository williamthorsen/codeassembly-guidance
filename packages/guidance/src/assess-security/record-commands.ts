/** The commands that append a run's records, seal the run, and print each finding's status across the chain. */
import path from 'node:path';

import { readChainStatus } from './chain-status.ts';
import type { CommandContext, CommandResult } from './cli.ts';
import { type ParsedFlags, readRequired } from './flags.ts';
import { readInput } from './read-input.ts';
import { appendRecord, sealRun } from './records.ts';
import { RecordInputSchema } from './records-schemas.ts';

/**
 * Validates the record in `--file` and appends it to the run's `records.jsonl`, resolving a run record's predecessor
 * against the working directory.
 */
export function runRecord(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const input = readInput(path.resolve(context.root, readRequired(flags, 'file')), RecordInputSchema);
  const resolved =
    input.type === 'run' && input.predecessor !== null
      ? { ...input, predecessor: path.resolve(context.root, input.predecessor) }
      : input;
  const record = appendRecord(runDir, resolved, context.now());
  return record.type === 'run' ? { ok: true, id: record.id, runId: record.runId } : { ok: true, id: record.id };
}

/** Seals the run and prints the findings that the seal minted. */
export function runSeal(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = path.resolve(context.root, readRequired(flags, 'run-dir'));
  const seal = sealRun(runDir, context.now());
  return { ok: true, id: seal.id, minted: seal.minted.map(({ finding, observation }) => ({ finding, observation })) };
}

/** Prints each finding's status across the chain whose head is the run. */
export function runStatus(flags: ParsedFlags, context: CommandContext): CommandResult {
  return { ok: true, ...readChainStatus(path.resolve(context.root, readRequired(flags, 'run-dir'))) };
}

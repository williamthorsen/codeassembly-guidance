/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import process from 'node:process';
import type { Readable } from 'node:stream';

import { detectStoreLayout } from '@williamthorsen/kb/layout';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { editAssertion } from './edit-assertion.ts';
import { parseArgs } from './parse-args.ts';
import { absoluteNotePath, loadAliasesForKb, prepareOperation, resolveKbForPath } from './prepare-operation.ts';
import { runAddAddressedBy } from './run-add-addressed-by.ts';
import { runSupersedeWith } from './run-supersede-with.ts';
import type { EditResult, EditSingleSuccess, ParsedArgs } from './types.ts';

/** Executes the helper from `process.argv` and writes the JSON result to stdout. */
async function main(): Promise<void> {
  try {
    const result = await runEdit({
      argv: process.argv.slice(2),
      stdin: process.stdin,
      startDir: process.cwd(),
      now: new Date(),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = describeError(error);
    process.stderr.write(`kb-edit: ${message}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'kb-edit')) {
  await main();
}

/**
 * Runs the helper end to end, from argv to the note written back.
 *
 * A recoverable failure returns a structured `{ ok: false, ... }` result; a system failure propagates to `main`.
 *
 * @internal - Exported to allow testing.
 */
export async function runEdit(input: {
  argv: readonly string[];
  stdin: Readable;
  startDir: string;
  now: Date;
  home?: string;
}): Promise<EditResult> {
  let args: ParsedArgs;
  try {
    args = parseArgs(input.argv);
  } catch (error) {
    return {
      ok: false,
      error: 'invalid-args',
      message: describeError(error),
    };
  }

  if (args.operation === 'supersede-with') {
    return runSupersedeWith({
      args,
      startDir: input.startDir,
      now: input.now,
      ...(input.home !== undefined && { home: input.home }),
    });
  }

  if (args.operation === 'add-addressed-by') {
    return runAddAddressedBy({
      args,
      startDir: input.startDir,
      now: input.now,
      ...(input.home !== undefined && { home: input.home }),
    });
  }

  const notePath = absoluteNotePath({ path: args.path, startDir: input.startDir });

  const kbOutcome = await resolveKbForPath({ notePath, ...(input.home !== undefined && { home: input.home }) });
  if (!kbOutcome.ok) {
    return kbOutcome.failure;
  }

  const aliases = await loadAliasesForKb({ kb: kbOutcome.kb });

  const edited = await editAssertion({
    kb: kbOutcome.kb,
    layout: await detectStoreLayout(kbOutcome.kb.path),
    notePath,
    prepare: (record) => prepareOperation({ args, record, aliases, now: input.now, stdin: input.stdin }),
  });
  if (!edited.ok) {
    return edited.failure;
  }

  const success: EditSingleSuccess = {
    ok: true,
    operation: args.operation,
    path: notePath,
    kb: kbOutcome.kb,
    record: edited.record,
  };
  if (edited.prepared.originalTags !== undefined) {
    success.originalTags = edited.prepared.originalTags;
  }
  if (edited.prepared.canonicalTags !== undefined) {
    success.canonicalTags = edited.prepared.canonicalTags;
  }
  return success;
}

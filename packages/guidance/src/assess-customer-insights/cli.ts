/** The customer-insights helper: every mechanical step of a run, each printing one JSON result. */

import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { CommandError } from '../assess-security/command-error.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { parseFlags } from './cli-flags.ts';
import { COMMAND_HANDLERS, type CommandContext } from './cli-handlers.ts';

/** The helper's commands, by name. */
export const COMMAND_NAMES: readonly string[] = Object.keys(COMMAND_HANDLERS);

/** Executes the helper from `process.argv`, writing the JSON result to stdout and exiting non-zero on a failure. */
async function main(): Promise<void> {
  try {
    const result = await runCli(process.argv.slice(2), { root: process.cwd(), now: () => new Date() });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result['ok'] !== true) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`assess-customer-insights: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'assess-customer-insights')) {
  await main();
}

/** Runs one command. Invalid arguments and a failed step become structured `{ ok: false }` results. */
export async function runCli(argv: readonly string[], context: CommandContext): Promise<Record<string, unknown>> {
  const [command, ...rest] = argv;
  try {
    const flags = parseFlags(rest);
    const handler =
      command !== undefined && Object.hasOwn(COMMAND_HANDLERS, command) ? COMMAND_HANDLERS[command] : undefined;
    if (command === undefined || handler === undefined) {
      throw new CommandError(
        'invalid-args',
        `expected a command (${COMMAND_NAMES.join(', ')}), got "${command ?? ''}"`,
      );
    }
    return await handler(flags, context);
  } catch (error) {
    if (error instanceof CommandError)
      return { ok: false, error: error.code, message: error.message, ...error.details };
    return { ok: false, error: 'command-failed', message: describeError(error) };
  }
}

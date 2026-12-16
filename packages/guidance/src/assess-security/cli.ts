/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/**
 * CLI entry for the security-review helper.
 *
 * Each command serves one mechanical step of the security-review brief and keeps the run record, `run.json`, in the
 * run directory. Every command prints one JSON result.
 */
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags } from '../lib/parse-flags.ts';
import { CommandError } from './command-error.ts';
import { type ExportDependencies, exportTree, realExportDependencies } from './export-tree.ts';
import { stampStage, updateRunRecord } from './run-record.ts';
import { STAGE_NUMBERS, type StageNumber } from './schemas.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  root: string;
  tree: ExportDependencies;
  now(): Date;
}

/** A command's result: a success payload, or a structured failure that the helper reports at exit 1. */
export type CommandResult = { ok: false; error: string; message: string } | ({ ok: true } & Record<string, unknown>);

const COMMANDS = ['clock', 'export'] as const;

type FlagName = 'commit' | 'event' | 'exclude' | 'out' | 'root' | 'run-dir' | 'scope' | 'stage';

const REPEATABLE_FLAGS: ReadonlySet<FlagName> = new Set(['exclude', 'scope']);

const FLAG_SPECS: ReadonlyArray<FlagSpec<FlagName>> = [
  { name: 'commit', takesValue: true },
  { name: 'event', takesValue: true },
  { name: 'exclude', takesValue: true },
  { name: 'out', takesValue: true },
  { name: 'root', takesValue: true },
  { name: 'run-dir', takesValue: true },
  { name: 'scope', takesValue: true },
  { name: 'stage', takesValue: true },
];

/** Executes the helper from `process.argv`, writing the JSON result to stdout and exiting non-zero on a failure. */
function main(): void {
  try {
    const result = runCli(process.argv.slice(2), {
      root: process.cwd(),
      tree: realExportDependencies,
      now: () => new Date(),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`assess-security: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'assess-security')) {
  main();
}

/** Runs one command. Invalid arguments and a failed step become structured `{ ok: false }` results. */
export function runCli(argv: readonly string[], context: CommandContext): CommandResult {
  const [command, ...rest] = argv;
  try {
    const flags = parseFlags(rest);
    switch (command) {
      case 'clock':
        return runClock(flags, context);
      case 'export':
        return runExport(flags, context);
      default:
        throw new CommandError('invalid-args', `expected a command (${COMMANDS.join(', ')}), got "${command ?? ''}"`);
    }
  } catch (error) {
    if (error instanceof CommandError) return { ok: false, error: error.code, message: error.message };
    return { ok: false, error: 'command-failed', message: describeError(error) };
  }
}

/** Stamps the start or end of `--stage` into the run record. */
function runClock(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const stage = parseStage(readRequired(flags, 'stage'));
  const event = readRequired(flags, 'event');
  if (event !== 'start' && event !== 'end') {
    throw new CommandError('invalid-args', `--event expects start or end, got "${event}"`);
  }
  const record = updateRunRecord(runDir, (current) => stampStage(current, stage, event, context.now()));
  return { ok: true, stage, event, time: record.stages[stage]?.[event] };
}

/** Exports the scoped tree at `--commit` into `--out` and records it in the run record. */
function runExport(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const root = path.resolve(context.root, readSingle(flags, 'root') ?? '.');
  const out = path.resolve(context.root, readRequired(flags, 'out'));
  const scope = flags.get('scope') ?? [];
  if (scope.length === 0 || scope.includes('')) throw new CommandError('invalid-args', '--scope is required');
  const exported = exportTree(
    { root, commit: readRequired(flags, 'commit'), scope, exclude: flags.get('exclude') ?? [], out },
    context.tree,
  );
  updateRunRecord(runDir, (record) => ({ ...record, export: exported }));
  return { ok: true, commit: exported.commit, out, files: exported.files.length };
}

// region | Helpers

/** Parsed flags: every value of each flag in the order given. */
type ParsedFlags = ReadonlyMap<FlagName, readonly string[]>;

/** Scans the command's flags, refusing a positional argument and a repeated single-value flag. */
function parseFlags(argv: readonly string[]): ParsedFlags {
  let scanned;
  try {
    scanned = scanFlags(argv, FLAG_SPECS);
  } catch (error) {
    throw new CommandError('invalid-args', describeError(error));
  }
  if (scanned.positionals.length > 0) {
    throw new CommandError('invalid-args', `unexpected argument "${scanned.positionals[0]}"`);
  }
  const flags = new Map<FlagName, string[]>();
  for (const flag of scanned.flags) {
    const values = flags.get(flag.name) ?? [];
    if (values.length > 0 && !REPEATABLE_FLAGS.has(flag.name)) {
      throw new CommandError('invalid-args', `--${flag.name} may be given once`);
    }
    values.push(flag.value ?? '');
    flags.set(flag.name, values);
  }
  return flags;
}

/** Parses `--stage` as one of the brief's stage numbers. */
function parseStage(value: string): StageNumber {
  const stage = STAGE_NUMBERS.find((candidate) => candidate === value);
  if (stage === undefined) {
    throw new CommandError('invalid-args', `--stage expects a stage from 0 to 6, got "${value}"`);
  }
  return stage;
}

/** Returns the value of a required flag, throwing `invalid-args` when it is absent or empty. */
function readRequired(flags: ParsedFlags, name: FlagName): string {
  const value = readSingle(flags, name);
  if (value === undefined || value === '') throw new CommandError('invalid-args', `--${name} is required`);
  return value;
}

/** Returns the single value of a flag, or undefined when it is absent. */
function readSingle(flags: ParsedFlags, name: FlagName): string | undefined {
  return flags.get(name)?.[0];
}

/** Resolves the required `--run-dir` against the context's root. */
function resolveRunDir(flags: ParsedFlags, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, 'run-dir'));
}

// endregion | Helpers

/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/**
 * CLI entry for the security-review helper.
 *
 * Each command serves one mechanical step of the security-review brief and keeps the run record, `run.json`, in the
 * run directory. Every command prints one JSON result.
 */
import os from 'node:os';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { runAdd } from './add.ts';
import { runCheckDeliverable } from './check-deliverable.ts';
import {
  resolveOptionalPath,
  resolveOut,
  resolveRequiredPath,
  resolveRunDir,
  runBaselineCommand,
  runClock,
  runConvert,
  runDisposeLead,
  runExport,
  runInitRun,
  runLocateRun,
  runPreflightCommand,
  runSchema,
  runShow,
  runStageRules,
  runValidate,
} from './cli-handlers.ts';
import { CommandError } from './command-error.ts';
import { COMMAND_SPECS, type CommandName, type CommandSpec, isCommandName } from './command-specs.ts';
import { runCoverage, runMerge, runReadingDepth, runRefuterInput, runTraceInput } from './data-commands.ts';
import { type ExportDependencies, realExportDependencies } from './export-tree.ts';
import { type ParsedFlags, parseFlags } from './flags.ts';
import { resolveHelp } from './help.ts';
import { runJournalCommand, runJournaled } from './journal-command.ts';
import { runMatch } from './match.ts';
import { runMatchInput } from './match-input.ts';
import { type BrowserProbe, realBrowserProbe } from './pdf-renderer.ts';
import { runPiiScan } from './pii-scan-command.ts';
import { runRecord, runRule, runSeal, runStatus } from './record-commands.ts';
import { runReport } from './report-command.ts';
import { runChallengeInput, runQueue, runReadingGuideInput } from './review-commands.ts';
import { realRunFiles, type RunFiles } from './run-location.ts';
import type { ScanDependencies } from './scanners/scanner.ts';
import { realToolDependencies } from './tools.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  root: string;
  /** The user's home directory, under which the standing ruleset and the harness's project directories live. */
  home: string;
  /** The directory under which a command creates its scratch directories. */
  tmpdir: string;
  scan: ScanDependencies;
  /** What the search for the browser that prints the deliverable reads from the machine. */
  browser: BrowserProbe;
  tree: ExportDependencies;
  /** The filesystem calls that create a run directory and probe it for writes. */
  files: RunFiles;
  now(): Date;
}

/** A command's result: a success payload, or a structured failure that the helper reports at exit 1. */
export type CommandResult =
  ({ ok: false; error: string; message: string } & Record<string, unknown>) | ({ ok: true } & Record<string, unknown>);

/** Each command's handler, which reads its flags and its context. */
const COMMAND_HANDLERS: Readonly<Record<CommandName, (flags: ParsedFlags, context: CommandContext) => CommandResult>> =
  {
    add: (flags, context) =>
      runAdd(resolveRunDir(flags, context), {
        file: resolveRequiredPath(flags, 'file', context),
        brief: resolveOptionalPath(flags, 'brief', context),
        now: context.now(),
      }),
    baseline: runBaselineCommand,
    'challenge-input': (flags, context) => runChallengeInput(resolveRunDir(flags, context)),
    'check-deliverable': (flags, context) =>
      runCheckDeliverable(resolveRunDir(flags, context), { brief: resolveOptionalPath(flags, 'brief', context) }),
    clock: runClock,
    convert: runConvert,
    coverage: (flags, context) => runCoverage(resolveRunDir(flags, context)),
    'dispose-lead': runDisposeLead,
    export: runExport,
    'init-run': runInitRun,
    journal: runJournalCommand,
    'locate-run': runLocateRun,
    match: (flags, context) =>
      runMatch(resolveRunDir(flags, context), {
        file: resolveRequiredPath(flags, 'file', context),
        brief: resolveOptionalPath(flags, 'brief', context),
        now: context.now(),
      }),
    'match-input': (flags, context) => runMatchInput(resolveRunDir(flags, context)),
    merge: (flags, context) =>
      runMerge(resolveRunDir(flags, context), flags, {
        brief: resolveOptionalPath(flags, 'brief', context),
        now: context.now(),
      }),
    'pii-scan': (flags, context) => runPiiScan(resolveRunDir(flags, context), flags.get('class') ?? []),
    preflight: runPreflightCommand,
    queue: (flags, context) =>
      runQueue(resolveRunDir(flags, context), flags, resolveOptionalPath(flags, 'brief', context)),
    'reading-depth': (flags, context) => runReadingDepth(resolveRunDir(flags, context), flags),
    'reading-guide-input': (flags, context) => runReadingGuideInput(resolveRunDir(flags, context)),
    record: runRecord,
    'refuter-input': (flags, context) => runRefuterInput(resolveRunDir(flags, context)),
    report: (flags, context) =>
      runReport(resolveRunDir(flags, context), {
        out: resolveOut(flags, context),
        template: resolveRequiredPath(flags, 'template', context),
        brief: resolveOptionalPath(flags, 'brief', context),
        git: (args, root) => context.tree.git(args, root),
        chrome: resolveOptionalPath(flags, 'chrome', context),
        browser: context.browser,
        tools: context.scan,
        tmpdir: context.tmpdir,
      }),
    rule: runRule,
    schema: (flags) => runSchema(flags),
    seal: runSeal,
    show: runShow,
    'stage-semgrep-rules': runStageRules,
    status: runStatus,
    'trace-input': (flags, context) => runTraceInput(resolveRunDir(flags, context)),
    validate: runValidate,
  };

/** The helper's commands, by name. */
export const COMMAND_NAMES: readonly string[] = Object.keys(COMMAND_HANDLERS);

/**
 * Executes the helper from `process.argv`, writing the requested help, or else the JSON result, to stdout, and exiting
 * non-zero on a failure.
 */
function main(): void {
  const argv = process.argv.slice(2);
  const help = resolveHelp(argv);
  if (help !== undefined) {
    process.stdout.write(help);
    return;
  }
  try {
    const result = runCli(argv, {
      root: process.cwd(),
      home: os.homedir(),
      tmpdir: os.tmpdir(),
      browser: realBrowserProbe,
      scan: { ...realToolDependencies, git: (args, root) => realExportDependencies.git(args, root) },
      tree: realExportDependencies,
      files: realRunFiles,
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
    if (command === undefined || !isCommandName(command)) {
      const commands = Object.keys(COMMAND_HANDLERS).join(', ');
      throw new CommandError('invalid-args', `expected a command (${commands}), got "${command ?? ''}"`);
    }
    const spec: CommandSpec = COMMAND_SPECS[command];
    const flags = parseFlags(rest, { name: command, flags: spec.flags.map((flag) => flag.name) });
    return runJournaled(command, COMMAND_HANDLERS[command], flags, context);
  } catch (error) {
    if (error instanceof CommandError) {
      return { ok: false, error: error.code, message: error.message, ...error.details };
    }
    return { ok: false, error: 'command-failed', message: describeError(error) };
  }
}

// region | Helpers

// endregion | Helpers

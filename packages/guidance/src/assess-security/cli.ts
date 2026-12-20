/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/**
 * CLI entry for the security-review helper.
 *
 * Each command serves one mechanical step of the security-review brief and keeps the run record, `run.json`, in the
 * run directory. Every command prints one JSON result.
 */
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { z } from 'zod';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { listSecrets, runBaseline } from './baseline.ts';
import { validateChallenge } from './challenge-input.ts';
import { CommandError } from './command-error.ts';
import { COMMAND_SPECS, type CommandName, type CommandSpec, isCommandName } from './command-specs.ts';
import { convertRun } from './convert.ts';
import { runCoverage, runMerge, runReadingDepth, runRefuterInput, runTraceInput } from './data-commands.ts';
import { disposeLead } from './dispose.ts';
import { type ExportDependencies, exportTree, realExportDependencies } from './export-tree.ts';
import { FILE_KINDS } from './file-kinds.ts';
import {
  type FlagName,
  type ParsedFlags,
  parseFlags,
  parseKind,
  parseLineNumber,
  parsePurpose,
  parseStage,
  readRequired,
  readSingle,
} from './flags.ts';
import { resolveHelp } from './help.ts';
import { runJournalCommand, runJournaled } from './journal-command.ts';
import { findFlaggedLines, showMasked } from './masked-view.ts';
import { runMatch, runMatchInput } from './match.ts';
import { runPiiScan } from './pii-scan-command.ts';
import { runPreflight } from './preflight.ts';
import { readInput } from './read-input.ts';
import { validateReadingGuide } from './reading-guide-input.ts';
import { runRecord, runRule, runSeal, runStatus } from './record-commands.ts';
import { appendRecord, checkPredecessor, HELPER } from './records.ts';
import { runReport } from './report-command.ts';
import { runChallengeInput, runQueue, runReadingGuideInput } from './review-commands.ts';
import { DEFAULT_RULES_DIR_SEGMENTS } from './rules-manifest.ts';
import { initRun, locateRun, realRunFiles, type RunFiles } from './run-location.ts';
import { readRunRecord, requireExport, stampStage, updateRunRecord } from './run-record.ts';
import type { ScanDependencies } from './scanners/scanner.ts';
import { RECORDS_BRIEF_VERSION } from './schemas.ts';
import { stageSemgrepRules } from './stage-rules.ts';
import { realToolDependencies, SCANNER_NAMES } from './tools.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  root: string;
  /** The user's home directory, under which the standing ruleset and the harness's project directories live. */
  home: string;
  /** The directory under which a command creates its scratch directories. */
  tmpdir: string;
  scan: ScanDependencies;
  tree: ExportDependencies;
  /** The filesystem calls that create a run directory and probe it for writes. */
  files: RunFiles;
  now(): Date;
}

/** A command's result: a success payload, or a structured failure that the helper reports at exit 1. */
export type CommandResult =
  ({ ok: false; error: string; message: string } & Record<string, unknown>) | ({ ok: true } & Record<string, unknown>);

/** The directory that holds osv-scanner's offline databases when `--cache-dir` is not given. */
export const DEFAULT_CACHE_DIR = path.join(os.tmpdir(), 'assess-security', 'osv-db');

/** Each command's handler, which reads its flags and its context. */
const COMMAND_HANDLERS: Readonly<Record<CommandName, (flags: ParsedFlags, context: CommandContext) => CommandResult>> =
  {
    baseline: runBaselineCommand,
    'challenge-input': (flags, context) => runChallengeInput(resolveRunDir(flags, context)),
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
        brief: resolveRequiredPath(flags, 'brief', context),
        now: context.now(),
      }),
    'match-input': (flags, context) => runMatchInput(resolveRunDir(flags, context)),
    merge: (flags, context) => {
      const brief = readSingle(flags, 'brief');
      return runMerge(resolveRunDir(flags, context), flags, {
        brief: brief === undefined ? undefined : path.resolve(context.root, brief),
        now: context.now(),
      });
    },
    'pii-scan': (flags, context) => runPiiScan(resolveRunDir(flags, context), flags.get('class') ?? []),
    preflight: runPreflightCommand,
    queue: (flags, context) => runQueue(resolveRunDir(flags, context), flags),
    'reading-depth': (flags, context) => runReadingDepth(resolveRunDir(flags, context), flags),
    'reading-guide-input': (flags, context) => runReadingGuideInput(resolveRunDir(flags, context)),
    record: runRecord,
    'refuter-input': (flags, context) => runRefuterInput(resolveRunDir(flags, context)),
    report: (flags, context) =>
      runReport(resolveRunDir(flags, context), {
        out: resolveOut(flags, context),
        template: resolveRequiredPath(flags, 'template', context),
        brief: resolveRequiredPath(flags, 'brief', context),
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

/** Runs the stage 1 scanners over the exported tree and records each one in the run record. */
function runBaselineCommand(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.baseline?.tools.some((tool) => SCANNER_NAMES.some((name) => name === tool.name)) === true) {
    throw new CommandError('invalid-args', 'the run record already has a baseline; use a new run directory');
  }
  const semgrepConfig = readSingle(flags, 'semgrep-config');
  const semgrepPath = semgrepConfig === undefined ? undefined : path.resolve(context.root, semgrepConfig);
  if (semgrepPath !== undefined && !existsSync(semgrepPath)) {
    throw new CommandError('invalid-args', `--semgrep-config does not exist: ${semgrepPath}`);
  }
  const tools = runBaseline(
    {
      runDir,
      exported,
      cacheDir: path.resolve(context.root, readSingle(flags, 'cache-dir') ?? DEFAULT_CACHE_DIR),
      semgrepConfig: semgrepPath,
      allowFetch: flags.has('allow-fetch'),
      toolPaths: parseToolPaths(flags.get('tool') ?? [], context),
    },
    context.scan,
  );
  updateRunRecord(runDir, (current) => ({
    ...current,
    baseline: { tools: [...(current.baseline?.tools ?? []), ...tools] },
  }));
  return {
    ok: true,
    tools: tools.map(({ name, status, reason, counts }) => ({ name, status, reason, counts })),
    secrets: listSecrets(runDir, tools),
  };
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

/** Converts the finished run in `--run-dir`, which predates the records, into a records-only run in `--out`. */
function runConvert(flags: ParsedFlags, context: CommandContext): CommandResult {
  const consolidations = readSingle(flags, 'consolidations');
  const findingTexts = readSingle(flags, 'finding-texts');
  const result = convertRun({
    runDir: resolveRunDir(flags, context),
    out: resolveRequiredPath(flags, 'out', context),
    brief: resolveRequiredPath(flags, 'brief', context),
    consolidations: consolidations === undefined ? undefined : path.resolve(context.root, consolidations),
    findingTexts: findingTexts === undefined ? undefined : path.resolve(context.root, findingTexts),
    now: context.now(),
  });
  return { ...result };
}

/** Marks the saved result `--id` as dismissed with `--reason`. */
function runDisposeLead(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const result = disposeLead(runDir, readRunRecord(runDir), readRequired(flags, 'id'), readRequired(flags, 'reason'));
  return { ok: true, id: result.id, tool: result.tool, disposition: result.disposition };
}

/** Exports the scoped tree at `--commit` into `--out`, outside the run directory, and records it in the run record. */
function runExport(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const purpose = parsePurpose(readRequired(flags, 'purpose'));
  const root = path.resolve(context.root, readSingle(flags, 'root') ?? '.');
  const out = path.resolve(context.root, readRequired(flags, 'out'));
  const fromRunDir = path.relative(runDir, out);
  if (!fromRunDir.startsWith('..') && !path.isAbsolute(fromRunDir)) {
    throw new CommandError('invalid-args', '--out may not be the run directory or inside it');
  }
  const scope = flags.get('scope') ?? [];
  if (scope.length === 0 || scope.includes('')) throw new CommandError('invalid-args', '--scope is required');
  const current = readRunRecord(runDir);
  if (current.export !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has an export; use a new run directory');
  }
  const writesRecords = current.briefVersion >= RECORDS_BRIEF_VERSION;
  const predecessorFlag = readSingle(flags, 'predecessor');
  if (predecessorFlag !== undefined && !writesRecords) {
    throw new CommandError('invalid-args', `--predecessor needs a run begun under brief ${RECORDS_BRIEF_VERSION}`);
  }
  const predecessor = predecessorFlag === undefined ? null : path.resolve(context.root, predecessorFlag);
  if (predecessor !== null) checkPredecessor(runDir, predecessor);
  const exclude = flags.get('exclude') ?? [];
  const exported = exportTree({ root, commit: readRequired(flags, 'commit'), scope, exclude, out }, context.tree);
  const manifest = writesRecords
    ? appendRecord(
        runDir,
        { type: 'run', by: HELPER, commit: exported.commit, scope: [...scope], exclude: [...exclude], predecessor },
        context.now(),
      )
    : undefined;
  const revealFlagged = flags.has('reveal-flagged');
  updateRunRecord(runDir, (record) => ({
    ...record,
    purpose,
    ...(revealFlagged && { revealFlagged }),
    export: exported,
  }));
  return {
    ok: true,
    commit: exported.commit,
    out,
    counts: { files: exported.files.length },
    purpose,
    revealFlagged,
    runId: manifest?.type === 'run' ? manifest.runId : null,
  };
}

/** Creates a run directory and, for a run in a knowledge base, the ticket's pointer to it. */
function runInitRun(flags: ParsedFlags, context: CommandContext): CommandResult {
  const ticketDir = readSingle(flags, 'ticket-dir');
  const kb = readSingle(flags, 'kb');
  const kbPath = readSingle(flags, 'kb-path');
  const result = initRun(
    {
      runDir: resolveRunDir(flags, context),
      ...(ticketDir !== undefined && { ticketDir: path.resolve(context.root, ticketDir) }),
      ...(kb !== undefined && { kb }),
      ...(kbPath !== undefined && { kbPath: path.resolve(context.root, kbPath) }),
    },
    context.files,
  );
  return { ok: true, ...result };
}

/** Reports a ticket directory's newest run, local or through a pointer, or a named run, and whether it can resume. */
function runLocateRun(flags: ParsedFlags, context: CommandContext): CommandResult {
  const ticketDir = readSingle(flags, 'ticket-dir');
  const runDir = readSingle(flags, 'run-dir');
  const source =
    runDir !== undefined && ticketDir === undefined
      ? { runDir: path.resolve(context.root, runDir) }
      : ticketDir !== undefined && runDir === undefined
        ? { ticketDir: path.resolve(context.root, ticketDir) }
        : undefined;
  if (source === undefined) {
    throw new CommandError('invalid-args', 'locate-run expects exactly one of --ticket-dir and --run-dir');
  }
  return { ok: true, ...locateRun(source, { probeWrite: flags.has('probe-write') }, context.files) };
}

/** Reports what the machine has for a review and what it lacks, without writing anything. */
function runPreflightCommand(flags: ParsedFlags, context: CommandContext): CommandResult {
  const root = path.resolve(context.root, readSingle(flags, 'root') ?? '.');
  const report = runPreflight({ root, home: context.home, rulesDir: resolveRulesDir(flags, context) }, context.scan);
  return { ok: true, ...report };
}

/** Prints the JSON Schema of the `--kind` file. */
function runSchema(flags: ParsedFlags): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  return { ok: true, kind, schema: z.toJSONSchema(FILE_KINDS[kind]) };
}

/**
 * Prints a range of lines of an exported file with its literals, secrets, and personal data masked, and the facts of
 * each flagged line's values.
 */
function runShow(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  const from = parseLineNumber(flags, 'from') ?? 1;
  const to = parseLineNumber(flags, 'to');
  const flagged = findFlaggedLines(runDir, record);
  const file = readRequired(flags, 'file');
  return { ok: true, ...showMasked(exported, file, from, to, flagged, record.revealFlagged === true) };
}

/** Stages the OWASP-tagged rules of semgrep-rules at the pinned commit into the standing ruleset's directory. */
function runStageRules(flags: ParsedFlags, context: CommandContext): CommandResult {
  const staged = stageSemgrepRules(
    {
      rulesDir: resolveRulesDir(flags, context),
      tmpdir: context.tmpdir,
      replace: flags.has('replace'),
      now: context.now(),
    },
    (args, root) => context.tree.git(args, root),
  );
  return { ok: true, ...staged };
}

/**
 * Checks `--file` against the schema of the `--kind` file, and a challenge or a reading guide against its `--batch`.
 */
function runValidate(flags: ParsedFlags, context: CommandContext): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  const file = path.resolve(context.root, readRequired(flags, 'file'));
  const batch = readSingle(flags, 'batch');
  if (kind === 'challenge' || kind === 'reading-guide') {
    if (batch === undefined) throw new CommandError('invalid-args', `--kind ${kind} needs --batch`);
    const validate = kind === 'challenge' ? validateChallenge : validateReadingGuide;
    validate(file, path.resolve(context.root, batch));
    return { ok: true, kind, file };
  }
  if (batch !== undefined) {
    throw new CommandError('invalid-args', '--batch applies to --kind challenge and --kind reading-guide only');
  }
  readInput(file, FILE_KINDS[kind]);
  return { ok: true, kind, file };
}

// region | Helpers

/** Parses each `--tool name=path`, resolving the path against the context's root. */
function parseToolPaths(values: readonly string[], context: CommandContext): Map<string, string> {
  const paths = new Map<string, string>();
  for (const value of values) {
    const separator = value.indexOf('=');
    const name = separator === -1 ? '' : value.slice(0, separator);
    const toolPath = separator === -1 ? '' : value.slice(separator + 1);
    if (name === '' || toolPath === '' || paths.has(name)) {
      throw new CommandError('invalid-args', `--tool expects name=path, once per scanner, got "${value}"`);
    }
    paths.set(name, path.resolve(context.root, toolPath));
  }
  return paths;
}

/** Resolves the optional `--out` against the context's root. */
function resolveOut(flags: ParsedFlags, context: CommandContext): string | undefined {
  const out = readSingle(flags, 'out');
  if (out === '') throw new CommandError('invalid-args', '--out may not be empty');
  return out === undefined ? undefined : path.resolve(context.root, out);
}

/** Resolves a required path flag against the context's root. */
function resolveRequiredPath(flags: ParsedFlags, name: FlagName, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, name));
}

/** Resolves `--rules-dir` against the context's root, or returns the standing ruleset's directory. */
function resolveRulesDir(flags: ParsedFlags, context: CommandContext): string {
  const rulesDir = readSingle(flags, 'rules-dir');
  if (rulesDir === '') throw new CommandError('invalid-args', '--rules-dir may not be empty');
  return rulesDir === undefined
    ? path.join(context.home, ...DEFAULT_RULES_DIR_SEGMENTS)
    : path.resolve(context.root, rulesDir);
}

/** Resolves the required `--run-dir` against the context's root. */
function resolveRunDir(flags: ParsedFlags, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, 'run-dir'));
}

// endregion | Helpers

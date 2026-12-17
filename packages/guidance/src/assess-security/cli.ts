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

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags } from '../lib/parse-flags.ts';
import { runBaseline, saveResults } from './baseline.ts';
import { CommandError } from './command-error.ts';
import { disposeLead } from './dispose.ts';
import { type ExportDependencies, exportTree, realExportDependencies } from './export-tree.ts';
import { findFlaggedLines, showMasked } from './masked-view.ts';
import { parseClasses, scanPersonalData } from './personal-data.ts';
import { readRunRecord, stampStage, updateRunRecord } from './run-record.ts';
import type { ScanDependencies } from './scanners/scanner.ts';
import { STAGE_NUMBERS, type StageNumber } from './schemas.ts';
import { realToolDependencies, SCANNER_NAMES } from './tools.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  root: string;
  scan: ScanDependencies;
  tree: ExportDependencies;
  now(): Date;
}

/** A command's result: a success payload, or a structured failure that the helper reports at exit 1. */
export type CommandResult = { ok: false; error: string; message: string } | ({ ok: true } & Record<string, unknown>);

/** The name under which the personal-data pass is recorded among the baseline's tools. */
const PERSONAL_DATA_TOOL = 'personal-data';

/** The directory that holds osv-scanner's offline databases when `--cache-dir` is not given. */
export const DEFAULT_CACHE_DIR = path.join(os.tmpdir(), 'assess-security', 'osv-db');

const COMMANDS = ['baseline', 'clock', 'dispose-lead', 'export', 'pii-scan', 'show'] as const;

type FlagName =
  | 'allow-fetch'
  | 'cache-dir'
  | 'class'
  | 'commit'
  | 'event'
  | 'exclude'
  | 'file'
  | 'from'
  | 'id'
  | 'out'
  | 'reason'
  | 'root'
  | 'run-dir'
  | 'scope'
  | 'semgrep-config'
  | 'stage'
  | 'to'
  | 'tool';

const REPEATABLE_FLAGS: ReadonlySet<FlagName> = new Set(['class', 'exclude', 'scope', 'tool']);

const FLAG_SPECS: ReadonlyArray<FlagSpec<FlagName>> = [
  { name: 'allow-fetch', takesValue: false },
  { name: 'cache-dir', takesValue: true },
  { name: 'class', takesValue: true },
  { name: 'commit', takesValue: true },
  { name: 'event', takesValue: true },
  { name: 'exclude', takesValue: true },
  { name: 'file', takesValue: true },
  { name: 'from', takesValue: true },
  { name: 'id', takesValue: true },
  { name: 'out', takesValue: true },
  { name: 'reason', takesValue: true },
  { name: 'root', takesValue: true },
  { name: 'run-dir', takesValue: true },
  { name: 'scope', takesValue: true },
  { name: 'semgrep-config', takesValue: true },
  { name: 'stage', takesValue: true },
  { name: 'to', takesValue: true },
  { name: 'tool', takesValue: true },
];

/** Executes the helper from `process.argv`, writing the JSON result to stdout and exiting non-zero on a failure. */
function main(): void {
  try {
    const result = runCli(process.argv.slice(2), {
      root: process.cwd(),
      scan: { ...realToolDependencies, git: (args, root) => realExportDependencies.git(args, root) },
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
      case 'baseline':
        return runBaselineCommand(flags, context);
      case 'clock':
        return runClock(flags, context);
      case 'dispose-lead':
        return runDisposeLead(flags, context);
      case 'export':
        return runExport(flags, context);
      case 'pii-scan':
        return runPiiScan(flags, context);
      case 'show':
        return runShow(flags, context);
      default:
        throw new CommandError('invalid-args', `expected a command (${COMMANDS.join(', ')}), got "${command ?? ''}"`);
    }
  } catch (error) {
    if (error instanceof CommandError) return { ok: false, error: error.code, message: error.message };
    return { ok: false, error: 'command-failed', message: describeError(error) };
  }
}

/** Runs the stage 1 scanners over the exported tree and records each one in the run record. */
function runBaselineCommand(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const record = readRunRecord(runDir);
  if (record.export === undefined) {
    throw new CommandError('missing-export', 'the run record has no export; run `export` first');
  }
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
      exported: record.export,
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
    tools: tools.map(({ name, status, reason, results }) => ({ name, status, reason, results })),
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

/** Marks the saved result `--id` as dismissed with `--reason`. */
function runDisposeLead(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const result = disposeLead(runDir, readRunRecord(runDir), readRequired(flags, 'id'), readRequired(flags, 'reason'));
  return { ok: true, id: result.id, tool: result.tool, disposition: result.disposition };
}

/** Exports the scoped tree at `--commit` into `--out`, outside the run directory, and records it in the run record. */
function runExport(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const root = path.resolve(context.root, readSingle(flags, 'root') ?? '.');
  const out = path.resolve(context.root, readRequired(flags, 'out'));
  const fromRunDir = path.relative(runDir, out);
  if (!fromRunDir.startsWith('..') && !path.isAbsolute(fromRunDir)) {
    throw new CommandError('invalid-args', '--out may not be the run directory or inside it');
  }
  const scope = flags.get('scope') ?? [];
  if (scope.length === 0 || scope.includes('')) throw new CommandError('invalid-args', '--scope is required');
  if (readRunRecord(runDir).export !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has an export; use a new run directory');
  }
  const exported = exportTree(
    { root, commit: readRequired(flags, 'commit'), scope, exclude: flags.get('exclude') ?? [], out },
    context.tree,
  );
  updateRunRecord(runDir, (record) => ({ ...record, export: exported }));
  return { ok: true, commit: exported.commit, out, files: exported.files.length };
}

/** Scans the exported tree for the `--class` classes of personal data and records the tool in the run record. */
function runPiiScan(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const classes = parseClasses(flags.get('class') ?? []);
  const record = readRunRecord(runDir);
  if (record.export === undefined) {
    throw new CommandError('missing-export', 'the run record has no export; run `export` first');
  }
  if (record.baseline?.tools.some((tool) => tool.name === PERSONAL_DATA_TOOL) === true) {
    throw new CommandError('invalid-args', 'the run record already has a personal-data scan; use a new run directory');
  }
  const scan = scanPersonalData(record.export, classes);
  const output = saveResults(runDir, PERSONAL_DATA_TOOL, scan.findings);
  const skipped = `skipped ${scan.skippedBinary} binary, ${scan.skippedLarge} large, and ${scan.skippedLinks} linked files`;
  updateRunRecord(runDir, (current) => ({
    ...current,
    baseline: {
      tools: [
        ...(current.baseline?.tools ?? []),
        {
          name: PERSONAL_DATA_TOOL,
          version: null,
          route: 'assess-security pii-scan',
          commands: [],
          status: 'ran',
          reason: null,
          detail: `classes: ${classes.join(', ')}; ${skipped}`,
          results: scan.findings.length,
          output,
        },
      ],
    },
  }));
  const counts = Object.fromEntries(
    classes.map((dataClass) => [dataClass, scan.findings.filter((finding) => finding.rule === dataClass).length]),
  );
  return { ok: true, results: scan.findings.length, counts, output };
}

/** Prints a range of lines of an exported file with its literals, secrets, and personal data masked. */
function runShow(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const record = readRunRecord(runDir);
  if (record.export === undefined) {
    throw new CommandError('missing-export', 'the run record has no export; run `export` first');
  }
  const from = parseLineNumber(flags, 'from') ?? 1;
  const to = parseLineNumber(flags, 'to');
  const flagged = findFlaggedLines(runDir, record);
  return { ok: true, ...showMasked(record.export, readRequired(flags, 'file'), from, to, flagged) };
}

// region | Helpers

/** Parses a line-number flag as a positive integer, if it is given. */
function parseLineNumber(flags: ParsedFlags, name: 'from' | 'to'): number | undefined {
  const value = readSingle(flags, name);
  if (value === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(value))
    throw new CommandError('invalid-args', `--${name} expects a line number, got "${value}"`);
  return Number(value);
}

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

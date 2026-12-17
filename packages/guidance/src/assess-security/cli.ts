/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/**
 * CLI entry for the security-review helper.
 *
 * Each command serves one mechanical step of the security-review brief and keeps the run record, `run.json`, in the
 * run directory. Every command prints one JSON result.
 */
import { existsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { z } from 'zod';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { runBaseline, saveResults } from './baseline.ts';
import { CommandError } from './command-error.ts';
import { computeCoverage } from './coverage.ts';
import { disposeLead } from './dispose.ts';
import { type ExportDependencies, exportTree, realExportDependencies } from './export-tree.ts';
import {
  type ParsedFlags,
  parseFlags,
  parseKind,
  parseLineNumber,
  parsePurpose,
  parseStage,
  readRequired,
  readSingle,
} from './flags.ts';
import { INPUT_KINDS } from './input-schemas.ts';
import { readLensReports } from './lens-reports.ts';
import { findFlaggedLines, showMasked } from './masked-view.ts';
import { mergeFindings, planDismissals } from './merge.ts';
import { parseClasses, scanPersonalData } from './personal-data.ts';
import { readInput } from './read-input.ts';
import { readRunRecord, requireExport, stampStage, updateRunRecord } from './run-record.ts';
import type { ScanDependencies } from './scanners/scanner.ts';
import { realToolDependencies, SCANNER_NAMES } from './tools.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  root: string;
  scan: ScanDependencies;
  tree: ExportDependencies;
  now(): Date;
}

/** A command's result: a success payload, or a structured failure that the helper reports at exit 1. */
export type CommandResult =
  ({ ok: false; error: string; message: string } & Record<string, unknown>) | ({ ok: true } & Record<string, unknown>);

/** The name under which the personal-data pass is recorded among the baseline's tools. */
const PERSONAL_DATA_TOOL = 'personal-data';

/** The file, inside the run directory, into which `merge` writes the merged findings. */
export const MERGED_FILE = 'merged.json';

/** The directory that holds osv-scanner's offline databases when `--cache-dir` is not given. */
export const DEFAULT_CACHE_DIR = path.join(os.tmpdir(), 'assess-security', 'osv-db');

const COMMANDS = [
  'baseline',
  'clock',
  'coverage',
  'dispose-lead',
  'export',
  'merge',
  'pii-scan',
  'schema',
  'show',
  'validate',
] as const;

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
      case 'coverage':
        return runCoverage(flags, context);
      case 'dispose-lead':
        return runDisposeLead(flags, context);
      case 'export':
        return runExport(flags, context);
      case 'merge':
        return runMerge(flags, context);
      case 'pii-scan':
        return runPiiScan(flags, context);
      case 'schema':
        return runSchema(flags);
      case 'show':
        return runShow(flags, context);
      case 'validate':
        return runValidate(flags, context);
      default:
        throw new CommandError('invalid-args', `expected a command (${COMMANDS.join(', ')}), got "${command ?? ''}"`);
    }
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

/** Computes coverage over the lens reports and replaces the run record's coverage section. */
function runCoverage(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const exported = requireExport(readRunRecord(runDir));
  const coverage = computeCoverage(exported, readLensReports(runDir));
  const record = updateRunRecord(runDir, (current) => ({ ...current, coverage }));
  const counts = { link: 0, lockfile: 0, binary: 0 };
  for (const { reason } of coverage.excluded) counts[reason] += 1;
  return {
    ok: true,
    purpose: record.purpose ?? null,
    reports: coverage.reports.length,
    readable: coverage.readable,
    read: coverage.read,
    unread: coverage.readable - coverage.read,
    complete: coverage.complete,
    groups: coverage.groups.map(({ directory, files }) => ({ directory, count: files.length })),
    excluded: counts,
  };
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
  if (readRunRecord(runDir).export !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has an export; use a new run directory');
  }
  const exported = exportTree(
    { root, commit: readRequired(flags, 'commit'), scope, exclude: flags.get('exclude') ?? [], out },
    context.tree,
  );
  updateRunRecord(runDir, (record) => ({ ...record, purpose, export: exported }));
  return { ok: true, commit: exported.commit, out, files: exported.files.length, purpose };
}

/** Merges the lens reports' findings into `merged.json`, and marks the leads that the reports dismiss. */
function runMerge(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const record = readRunRecord(runDir);
  if (record.merge !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a merge; use a new run directory');
  }
  const decisions = { join: parseGroups(flags.get('join')), keepApart: parseGroups(flags.get('keep-apart')) };
  const reports = readLensReports(runDir);
  const merged = mergeFindings(reports, decisions);
  const dismissals = planDismissals(runDir, record, reports);
  for (const { id, reason } of dismissals.dismiss) disposeLead(runDir, record, id, reason);
  writeFileSync(path.join(runDir, MERGED_FILE), `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  const counts = { items: merged.items.length, untraced: merged.untraced.length };
  updateRunRecord(runDir, (current) => ({ ...current, merge: { output: MERGED_FILE, ...counts, decisions } }));
  return {
    ok: true,
    output: MERGED_FILE,
    ...counts,
    joined: merged.items.filter((item) => item.sources.length > 1).map(({ id, sources }) => ({ id, sources })),
    leads: { dismissed: dismissals.dismiss.map(({ id }) => id), skipped: dismissals.skipped },
  };
}

/** Scans the exported tree for the `--class` classes of personal data and records the tool in the run record. */
function runPiiScan(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const classes = parseClasses(flags.get('class') ?? []);
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.baseline?.tools.some((tool) => tool.name === PERSONAL_DATA_TOOL) === true) {
    throw new CommandError('invalid-args', 'the run record already has a personal-data scan; use a new run directory');
  }
  const scan = scanPersonalData(exported, classes);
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

/** Prints the JSON Schema of the `--kind` file. */
function runSchema(flags: ParsedFlags): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  return { ok: true, kind, schema: z.toJSONSchema(INPUT_KINDS[kind]) };
}

/** Prints a range of lines of an exported file with its literals, secrets, and personal data masked. */
function runShow(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  const from = parseLineNumber(flags, 'from') ?? 1;
  const to = parseLineNumber(flags, 'to');
  const flagged = findFlaggedLines(runDir, record);
  return { ok: true, ...showMasked(exported, readRequired(flags, 'file'), from, to, flagged) };
}

/** Checks `--file` against the schema of the `--kind` file. */
function runValidate(flags: ParsedFlags, context: CommandContext): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  const file = path.resolve(context.root, readRequired(flags, 'file'));
  readInput(file, INPUT_KINDS[kind]);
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

/** Parses each value of a group flag as comma-separated references. */
function parseGroups(values: readonly string[] | undefined): string[][] {
  return (values ?? []).map((value) =>
    value
      .split(',')
      .map((reference) => reference.trim())
      .filter((reference) => reference !== ''),
  );
}

/** Resolves the required `--run-dir` against the context's root. */
function resolveRunDir(flags: ParsedFlags, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, 'run-dir'));
}

// endregion | Helpers

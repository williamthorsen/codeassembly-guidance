import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { AgentNotFoundError } from './adapters/adapter.ts';
import { ADAPTERS, DEFAULT_ADAPTER } from './adapters/registry.ts';
import { compareReports, ComparisonRefused, renderComparisonText } from './core/compare.ts';
import { DeployError } from './core/deploy.ts';
import { parseReport, renderReportText, ReportError, serializeReport } from './core/report.ts';
import { RunError, runScenarioSet } from './core/run.ts';
import { ScenarioError } from './core/scenario.ts';

/** The streams and working directory that the CLI writes to and resolves against. */
export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
}

const RUN_HELP = `Usage: skill-replay run --ref <ref> --scenarios <dir> [options]

Deploys the library at <ref> into the reference environment, runs each scenario's trials, and prints the report.

Options:
  --ref <ref>          Git ref of the library to deploy (required)
  --scenarios <dir>    Scenario set directory (required)
  --scenario <name>    Run only this scenario; repeatable
  --trials <n>         Trials per scenario, overriding each scenario's count
  --adapter <name>     Harness adapter: ${Object.keys(ADAPTERS).join(', ')} (default: ${DEFAULT_ADAPTER})
  --model <id>         Model to request from the harness
  --output <dir>       Directory for each trial's raw output and report.json (default: a new temporary directory)
  --json               Print the report as JSON
  -h, --help           Show this help

Exits 0 when every scenario ran, whatever its pass rate; 1 when the run fails; 2 on a usage error; 127 when the
harness's CLI is not installed.
`;

const COMPARE_HELP = `Usage: skill-replay compare <before.json> <after.json> [options]

Reports each scenario whose pass rate fell from the first report to the second, and each scenario in only one.

Options:
  --force              Compare reports whose models differ
  --json               Print the comparison as JSON
  -h, --help           Show this help

Exits 0 when no rate fell; 1 when one did; 2 on a usage error or reports that cannot be compared.
`;

const MAIN_HELP = `Usage: skill-replay <command> [options]

Replays a deployed skill headless against stubbed trackers and compares pass rates between refs.

Commands:
  run        Run a scenario set against the library at a ref
  compare    Compare two run reports

Options:
  -h, --help       Show this help
  -V, --version    Show the version

Run 'skill-replay <command> --help' for a command's options.
`;

/** Runs the CLI with `argv` (the arguments after the program name) and returns the exit code. */
export async function runCli(argv: ReadonlyArray<string>, io: CliIo): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === '--help' || command === '-h') {
    io.stdout(MAIN_HELP);
    return command === undefined ? 2 : 0;
  }
  if (command === '--version' || command === '-V') {
    io.stdout(`${readVersion()}\n`);
    return 0;
  }
  try {
    if (command === 'run') return await runCommand(rest, io);
    if (command === 'compare') return compareCommand(rest, io);
    return usageError(io, `unknown command: ${command}`);
  } catch (error) {
    return reportFailure(io, error);
  }
}

// region | Helpers

/** Runs `compare`. */
function compareCommand(argv: ReadonlyArray<string>, io: CliIo): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: { force: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help === true) {
    io.stdout(COMPARE_HELP);
    return 0;
  }
  const [beforePath, afterPath, ...extra] = positionals;
  if (beforePath === undefined || afterPath === undefined || extra.length > 0) {
    return usageError(io, 'compare takes two report files');
  }
  const before = readReport(path.resolve(io.cwd, beforePath));
  const after = readReport(path.resolve(io.cwd, afterPath));
  const comparison = compareReports(before, after, { force: values.force === true });
  io.stdout(
    values.json === true
      ? `${JSON.stringify(comparison, undefined, 2)}\n`
      : renderComparisonText(comparison, before, after),
  );
  return comparison.falls.length > 0 ? 1 : 0;
}

/** Returns a new default output directory under the system's temporary directory. */
function makeDefaultOutputDir(): string {
  const stamp = new Date()
    .toISOString()
    .replaceAll(/[-:]/gu, '')
    .replace(/\.\d+Z$/u, 'Z');
  return path.join(os.tmpdir(), 'skill-replay', stamp);
}

/** Reads and validates a report file. */
function readReport(filePath: string): ReturnType<typeof parseReport> {
  let text: string;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    throw new ReportError(`${filePath}: cannot be read`);
  }
  return parseReport(text, filePath);
}

/** Returns the package's version from its manifest. */
function readVersion(): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'));
  return typeof manifest === 'object' && manifest !== null && 'version' in manifest ? String(manifest.version) : '';
}

/** Reports a failure on stderr and returns the exit code that its kind takes. */
function reportFailure(io: CliIo, error: unknown): number {
  if (error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS')) {
    return usageError(io, error.message);
  }
  io.stderr(`skill-replay: ${describeError(error)}\n`);
  if (error instanceof AgentNotFoundError) return 127;
  if (error instanceof ScenarioError || error instanceof ReportError || error instanceof ComparisonRefused) return 2;
  if (error instanceof RunError && error.isUsageError) return 2;
  if (error instanceof DeployError || error instanceof RunError) return 1;
  return 1;
}

/** Runs `run`. */
async function runCommand(argv: ReadonlyArray<string>, io: CliIo): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      ref: { type: 'string' },
      scenarios: { type: 'string' },
      scenario: { type: 'string', multiple: true },
      trials: { type: 'string' },
      adapter: { type: 'string' },
      model: { type: 'string' },
      output: { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help === true) {
    io.stdout(RUN_HELP);
    return 0;
  }
  if (values.ref === undefined || values.scenarios === undefined)
    return usageError(io, 'run needs --ref and --scenarios');
  const trials = values.trials === undefined ? undefined : Number(values.trials);
  if (trials !== undefined && (!Number.isSafeInteger(trials) || trials < 1)) {
    return usageError(io, '--trials takes a positive integer');
  }
  const adapterName = values.adapter ?? DEFAULT_ADAPTER;
  const createAdapter = ADAPTERS[adapterName];
  if (createAdapter === undefined) return usageError(io, `unknown adapter: ${adapterName}`);

  const outputDir = values.output === undefined ? makeDefaultOutputDir() : path.resolve(io.cwd, values.output);
  io.stderr(`skill-replay: writing trials to ${outputDir}\n`);
  const repoRoot = execFileSync('git', ['-C', io.cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const report = await runScenarioSet({
    repoRoot,
    ref: values.ref,
    scenariosDir: path.resolve(io.cwd, values.scenarios),
    only: values.scenario ?? [],
    trials,
    adapter: createAdapter(),
    model: values.model,
    outputDir,
    onProgress: (line) => io.stderr(`${line}\n`),
  });
  const json = serializeReport(report);
  writeFileSync(path.join(outputDir, 'report.json'), json);
  io.stdout(values.json === true ? json : renderReportText(report));
  return 0;
}

/** Reports a usage error and returns its exit code. */
function usageError(io: CliIo, message: string): number {
  io.stderr(`skill-replay: ${message}\nRun 'skill-replay --help' for usage.\n`);
  return 2;
}

// endregion | Helpers

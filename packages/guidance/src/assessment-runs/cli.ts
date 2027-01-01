/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/**
 * CLI entry for the assessment-run records.
 *
 * `record` validates one run's record, writes it to the store as a new file, and commits and pushes that file, and
 * prints one JSON result. `rank` lists the scopes of the clones that stdin names by how far each is past due, as a
 * table or, under `--json`, as one JSON result.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags } from '../lib/parse-flags.ts';
import { readAll } from '../lib/stream-helpers.ts';
import { CommandError } from './command-error.ts';
import { formatRankTable } from './format-rank-table.ts';
import { type ProbeCommandRunner, realProbeCommandRunner } from './probe-command.ts';
import { buildRankHelp } from './rank-help.ts';
import { parseRulebookMarkers } from './rulebooks.ts';
import { type RankResult, runRank } from './run-rank.ts';
import { AssessmentRunSchema, normalizeTime, RECORD_SCHEMA_VERSION, type RulebookVersion } from './schema.ts';
import { buildRecordPath, resolveRunStore, STORE_PREFERENCE, toHomeForm, writeRecordFile } from './store.ts';
import { type GitRunner, realGitRunner, syncRecord } from './sync.ts';
import { type GhRunner, realGhRunner } from './ticket-state.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  cwd: string;
  home: string;
  now: Date;
  git: GitRunner;
  gh: GhRunner;
  runProbeCommand: ProbeCommandRunner;
  /** The text on stdin, which `rank` reads as clone paths. */
  stdin: string;
}

/** A command's structured failure: a refusal or a usage error. */
export interface CommandFailure {
  ok: false;
  error: string;
  message: string;
}

/** A command's result: a success payload, or a structured failure. */
export type CommandResult = CommandFailure | ({ ok: true } & Record<string, unknown>);

type FlagName =
  | 'accepted-count'
  | 'commit'
  | 'dry-run'
  | 'findings'
  | 'findings-count'
  | 'kind'
  | 'repository'
  | 'rulebook'
  | 'rulebook-version'
  | 'scope'
  | 'target'
  | 'ticket'
  | 'time';

const RECORD_FLAGS: ReadonlyArray<FlagSpec<FlagName>> = [
  { name: 'accepted-count', takesValue: true },
  { name: 'commit', takesValue: true },
  { name: 'dry-run', takesValue: false },
  { name: 'findings', takesValue: true },
  { name: 'findings-count', takesValue: true },
  { name: 'kind', takesValue: true },
  { name: 'repository', takesValue: true },
  { name: 'rulebook', takesValue: true },
  { name: 'rulebook-version', takesValue: true },
  { name: 'scope', takesValue: true },
  { name: 'target', takesValue: true },
  { name: 'ticket', takesValue: true },
  { name: 'time', takesValue: true },
];

const REPEATABLE: ReadonlySet<string> = new Set(['rulebook', 'rulebook-version']);

type RankFlagName = 'harness-dir' | 'json' | 'kind';

const RANK_FLAGS: ReadonlyArray<FlagSpec<RankFlagName>> = [
  { name: 'harness-dir', takesValue: true },
  { name: 'json', takesValue: false },
  { name: 'kind', takesValue: true },
];

/** The exit code of a usage error, as distinct from a refusal. */
const USAGE_EXIT_CODE = 2;

/** Executes the helper from `process.argv`, writing the JSON result, or the help, to stdout. */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(selectHelp(argv[0]));
    return;
  }
  try {
    const { stdout, exitCode } = await executeCli(argv, {
      cwd: process.cwd(),
      home: homedir(),
      now: new Date(),
      git: realGitRunner,
      gh: realGhRunner,
      runProbeCommand: realProbeCommandRunner,
      stdin: argv[0] === 'rank' && !process.stdin.isTTY ? await readAll(process.stdin) : '',
    });
    process.stdout.write(stdout);
    process.exitCode = exitCode;
  } catch (error) {
    process.stderr.write(`assessment-runs: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'assessment-runs')) {
  await main();
}

/** Returns the usage text that `--help` prints. */
export function buildHelp(): string {
  return [
    'assessment-runs: record assessment runs in the store that assessment_records.store names; prints a JSON result',
    '',
    'Usage:',
    '  assessment-runs record --kind <kind> --repository <owner/name> --scope <path> ... [--dry-run]',
    '  assessment-runs rank --harness-dir <path> [--kind <kind>] [--json] < clone-paths',
    '',
    'Commands:',
    '  record   Validate one run, write it to the store as a new file, then commit and push only that file',
    '  rank     List the scopes of the clones on stdin by how far each is past due',
    '',
    'Run "assessment-runs <command> --help" for its options.',
    '',
  ].join('\n');
}

/**
 * Runs one command and renders its output: the table of `rank` without `--json`, and otherwise the JSON result. Returns
 * the text for stdout and the exit code.
 */
export async function executeCli(
  argv: readonly string[],
  context: CommandContext,
): Promise<{ stdout: string; exitCode: number }> {
  const [command, ...rest] = argv;
  if (command === 'rank' && !rest.includes('--json')) {
    const outcome = await catchCommandError(async () => runRankCommand(rest, context));
    if (outcome.ok) return { stdout: formatRankTable(outcome), exitCode: 0 };
    return renderJson(outcome);
  }
  return renderJson(await runCli(argv, context));
}

/** Returns the usage text that `record --help` prints. */
export function buildRecordHelp(): string {
  return [
    'assessment-runs record: validate one run, write it to the store as a new file, then commit and push that file',
    '',
    'Usage:',
    '  assessment-runs record --kind <kind> --repository <owner/name> --scope <path> --ticket <url|ref>',
    '    --findings <path> --findings-count <n> [--commit <sha>] [--target <target>] [--accepted-count <n>]',
    '    [--time <iso>] [--rulebook <path>]... [--rulebook-version <slug>=<version>]... [--dry-run]',
    '',
    'Options:',
    '  --kind <kind>                 The assessment kind, in kebab-case, such as code-health',
    '  --repository <owner/name>     The assessed repository, as GitHub names it',
    '  --scope <path>                The assessed unit: one repository-relative path, or . for the whole repository',
    '  --ticket <url|ref>            The ticket of the run: its URL, or its ref when the ticket is local',
    '  --findings <path>             The findings artifact; a path under the home directory is stored in ~/ form',
    '  --findings-count <n>          The findings that the run reported',
    '  --accepted-count <n>          The findings that a triage accepted; at most --findings-count',
    '  --commit <sha>                The full SHA of the assessed commit',
    '  --target <target>             The served target that the run assessed, such as a URL; at least one of',
    '                                --commit and --target is required, and a run may name both',
    '  --time <iso>                  The run time, an ISO 8601 instant with an offset (default: now)',
    '  --rulebook <path>             A guidance file that the run read; records each rulebook marked in it',
    '  --rulebook-version <s>=<v>    A rulebook and the version that it declared, for a run whose files are gone',
    '  --dry-run                     Resolve and validate, and print the record and its path, without writing',
    '  -h, --help                    Print this help',
    '',
    `The store is the repository that ${STORE_PREFERENCE} names in ~/.agents/preferences.yaml, resolved through`,
    'the KB registry. A failed commit, fetch, rebase, or push is reported under "sync" and does not fail the command.',
    '',
    'Exit codes: 0 on success, 1 on a refusal, 2 on a usage error.',
    '',
  ].join('\n');
}

/** Runs one command. Every refusal and usage error becomes `{ ok: false }`. */
export async function runCli(argv: readonly string[], context: CommandContext): Promise<CommandResult> {
  const [command, ...rest] = argv;
  return catchCommandError(async () => {
    if (command === 'record') return runRecord(readFlags(rest, RECORD_FLAGS), context);
    if (command === 'rank') return runRankCommand(rest, context);
    throw new CommandError('invalid-args', `expected a command (record or rank), got "${command ?? ''}"`);
  });
}

// region | Helpers

type Flags<Name extends string = FlagName> = Map<Name, string[]>;

/** Runs a command, turning a `CommandError` or any other throw into a structured failure. */
async function catchCommandError<T>(run: () => Promise<T>): Promise<T | CommandFailure> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof CommandError) return { ok: false, error: error.code, message: error.message };
    return { ok: false, error: 'command-failed', message: describeError(error) };
  }
}

/** Builds the record from the flags, refusing an invalid one with every issue named. */
function buildRecord(flags: Flags, context: CommandContext, rulebooks: RulebookVersion[]): unknown {
  const rawTime = readOptional(flags, 'time') ?? context.now.toISOString();
  const time = normalizeTime(rawTime);
  if (time === undefined) throw new CommandError('invalid-args', `--time must be an ISO 8601 instant with an offset`);
  const commit = readOptional(flags, 'commit');
  const target = readOptional(flags, 'target');
  const accepted = readOptional(flags, 'accepted-count');
  const findings = toHomeForm(path.resolve(context.cwd, readRequired(flags, 'findings')), context.home);
  return {
    schemaVersion: RECORD_SCHEMA_VERSION,
    kind: readRequired(flags, 'kind'),
    repository: readRequired(flags, 'repository'),
    scope: readRequired(flags, 'scope'),
    time,
    ...(commit !== undefined && { commit }),
    ...(target !== undefined && { target }),
    rulebooks,
    ticket: readRequired(flags, 'ticket'),
    findings,
    outcome: {
      findings: readCount(readRequired(flags, 'findings-count'), 'findings-count'),
      ...(accepted !== undefined && { accepted: readCount(accepted, 'accepted-count') }),
    },
  };
}

/**
 * Collects the rulebooks from each `--rulebook` file and each `--rulebook-version` pair, keeping the first entry for a
 * slug, and returns the files that do not contain any marker.
 */
function collectRulebooks(flags: Flags, cwd: string): { rulebooks: RulebookVersion[]; skipped: string[] } {
  const bySlug = new Map<string, RulebookVersion>();
  const skipped: string[] = [];
  const files = flags.get('rulebook') ?? [];
  for (const file of files) {
    const absolute = path.resolve(cwd, file);
    let text: string;
    try {
      text = readFileSync(absolute, 'utf8');
    } catch (error) {
      throw new CommandError('rulebook-unreadable', `cannot read ${absolute}: ${describeError(error)}`);
    }
    const found = parseRulebookMarkers(text);
    if (found.length === 0) skipped.push(absolute);
    for (const rulebook of found) if (!bySlug.has(rulebook.slug)) bySlug.set(rulebook.slug, rulebook);
  }
  const pairs = flags.get('rulebook-version') ?? [];
  for (const pair of pairs) {
    const separator = pair.indexOf('=');
    if (separator <= 0 || separator === pair.length - 1) {
      throw new CommandError('invalid-args', `--rulebook-version must be <slug>=<version>, got "${pair}"`);
    }
    const slug = pair.slice(0, separator);
    if (!bySlug.has(slug)) bySlug.set(slug, { slug, version: pair.slice(separator + 1) });
  }
  const rulebooks = bySlug
    .values()
    .toArray()
    .toSorted((a, b) => a.slug.localeCompare(b.slug));
  return { rulebooks, skipped };
}

/** Parses a non-negative integer count, refusing anything else as a usage error. */
function readCount(value: string, flag: FlagName): number {
  if (!/^\d+$/.test(value)) throw new CommandError('invalid-args', `--${flag} must be a non-negative integer`);
  return Number.parseInt(value, 10);
}

/** Scans the flags, refusing a positional argument and a repeated flag that does not repeat. */
function readFlags<Name extends string>(argv: readonly string[], specs: ReadonlyArray<FlagSpec<Name>>): Flags<Name> {
  let scanned;
  try {
    scanned = scanFlags(argv, specs);
  } catch (error) {
    throw new CommandError('invalid-args', describeError(error));
  }
  if (scanned.positionals.length > 0) {
    throw new CommandError('invalid-args', `unexpected argument: ${scanned.positionals[0] ?? ''}`);
  }
  const flags: Flags<Name> = new Map();
  for (const { name, value } of scanned.flags) {
    const values = flags.get(name) ?? [];
    if (values.length > 0 && !REPEATABLE.has(name)) throw new CommandError('invalid-args', `--${name} given twice`);
    flags.set(name, [...values, value ?? '']);
  }
  return flags;
}

/** Returns a flag's value, or undefined when it is absent. */
function readOptional<Name extends string>(flags: Flags<Name>, name: Name): string | undefined {
  return flags.get(name)?.[0];
}

/** Returns a flag's value, refusing its absence as a usage error. */
function readRequired<Name extends string>(flags: Flags<Name>, name: Name): string {
  const value = readOptional(flags, name);
  if (value === undefined || value === '') throw new CommandError('invalid-args', `--${name} is required`);
  return value;
}

/** Renders a command's result as JSON, with its exit code. */
function renderJson(result: CommandResult): { stdout: string; exitCode: number } {
  const exitCode = result.ok ? 0 : result.error === 'invalid-args' ? USAGE_EXIT_CODE : 1;
  return { stdout: `${JSON.stringify(result, null, 2)}\n`, exitCode };
}

/** Parses the flags of `rank` and runs it. */
async function runRankCommand(argv: readonly string[], context: CommandContext): Promise<RankResult> {
  const flags = readFlags(argv, RANK_FLAGS);
  const kind = readOptional(flags, 'kind');
  const harnessDir = path.resolve(context.cwd, readRequired(flags, 'harness-dir'));
  return runRank({ harnessDir, ...(kind !== undefined && { kind }) }, context);
}

/** Validates and writes one record, then syncs it, or, under `--dry-run`, stops before the write. */
async function runRecord(flags: Flags, context: CommandContext): Promise<CommandResult> {
  const { rulebooks, skipped } = collectRulebooks(flags, context.cwd);
  const parsed = AssessmentRunSchema.safeParse(buildRecord(flags, context, rulebooks));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(record)'}: ${issue.message}`);
    throw new CommandError('invalid-record', issues.join('; '));
  }
  const record = parsed.data;

  const store = await resolveRunStore(context.home);
  if (!store.ok) throw new CommandError(store.error, store.message);
  const file = buildRecordPath(store.path, record);
  if (existsSync(file)) throw new CommandError('record-exists', `${file} already exists`);
  if (flags.has('dry-run'))
    return { ok: true, dryRun: true, store: store.name, path: file, record, skippedRulebooks: skipped };

  if (!writeRecordFile(file, record)) throw new CommandError('record-exists', `${file} already exists`);
  const title = `content: record ${record.kind} run of ${record.repository} at ${record.scope}`;
  const sync = syncRecord({ storePath: store.path, file, title }, context.git);
  return { ok: true, store: store.name, path: file, record, skippedRulebooks: skipped, sync };
}

/** Returns the help of the named command, or the helper's help. */
function selectHelp(command: string | undefined): string {
  if (command === 'record') return buildRecordHelp();
  if (command === 'rank') return buildRankHelp();
  return buildHelp();
}

// endregion | Helpers

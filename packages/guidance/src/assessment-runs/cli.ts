/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/**
 * CLI entry for the assessment-run records.
 *
 * `record` validates one run's record, writes it to the store as a new file, and commits and pushes that file. Every
 * command prints one JSON result.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags } from '../lib/parse-flags.ts';
import { CommandError } from './command-error.ts';
import { parseRulebookMarkers } from './rulebooks.ts';
import { AssessmentRunSchema, normalizeTime, RECORD_SCHEMA_VERSION, type RulebookVersion } from './schema.ts';
import { buildRecordPath, resolveRunStore, STORE_PREFERENCE, toHomeForm, writeRecordFile } from './store.ts';
import { type GitRunner, realGitRunner, syncRecord } from './sync.ts';

/** Everything a command reads from its environment, injected so that tests can supply fixtures. */
export interface CommandContext {
  cwd: string;
  home: string;
  now: Date;
  git: GitRunner;
}

/** A command's result: a success payload, or a structured failure. */
export type CommandResult = { ok: false; error: string; message: string } | ({ ok: true } & Record<string, unknown>);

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

const REPEATABLE: ReadonlySet<FlagName> = new Set(['rulebook', 'rulebook-version']);

/** The exit code of a usage error, as distinct from a refusal. */
const USAGE_EXIT_CODE = 2;

/** Executes the helper from `process.argv`, writing the JSON result, or the help, to stdout. */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(argv[0] === 'record' ? buildRecordHelp() : buildHelp());
    return;
  }
  try {
    const result = await runCli(argv, { cwd: process.cwd(), home: homedir(), now: new Date(), git: realGitRunner });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = result.error === 'invalid-args' ? USAGE_EXIT_CODE : 1;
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
    '',
    'Commands:',
    '  record   Validate one run, write it to the store as a new file, then commit and push only that file',
    '',
    'Run "assessment-runs record --help" for its options.',
    '',
  ].join('\n');
}

/** Returns the usage text that `record --help` prints. */
export function buildRecordHelp(): string {
  return [
    'assessment-runs record: validate one run, write it to the store as a new file, then commit and push that file',
    '',
    'Usage:',
    '  assessment-runs record --kind <kind> --repository <owner/name> --scope <path> --ticket <url|ref>',
    '    --findings <path> --findings-count <n> (--commit <sha> | --target <target>) [--accepted-count <n>]',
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
    '  --target <target>             The served target that the run assessed, such as a URL',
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
  try {
    if (command !== 'record')
      throw new CommandError('invalid-args', `expected a command (record), got "${command ?? ''}"`);
    return await runRecord(readFlags(rest), context);
  } catch (error) {
    if (error instanceof CommandError) return { ok: false, error: error.code, message: error.message };
    return { ok: false, error: 'command-failed', message: describeError(error) };
  }
}

// region | Helpers

type Flags = Map<FlagName, string[]>;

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
function readFlags(argv: readonly string[]): Flags {
  let scanned;
  try {
    scanned = scanFlags(argv, RECORD_FLAGS);
  } catch (error) {
    throw new CommandError('invalid-args', describeError(error));
  }
  if (scanned.positionals.length > 0) {
    throw new CommandError('invalid-args', `unexpected argument: ${scanned.positionals[0] ?? ''}`);
  }
  const flags: Flags = new Map();
  for (const { name, value } of scanned.flags) {
    const values = flags.get(name) ?? [];
    if (values.length > 0 && !REPEATABLE.has(name)) throw new CommandError('invalid-args', `--${name} given twice`);
    flags.set(name, [...values, value ?? '']);
  }
  return flags;
}

/** Returns a flag's value, or undefined when it is absent. */
function readOptional(flags: Flags, name: FlagName): string | undefined {
  return flags.get(name)?.[0];
}

/** Returns a flag's value, refusing its absence as a usage error. */
function readRequired(flags: Flags, name: FlagName): string {
  const value = readOptional(flags, name);
  if (value === undefined || value === '') throw new CommandError('invalid-args', `--${name} is required`);
  return value;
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

// endregion | Helpers

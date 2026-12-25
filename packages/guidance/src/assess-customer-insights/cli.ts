/** The customer-insights helper: every mechanical step of a run, each printing one JSON result. */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { z } from 'zod';

import { CommandError } from '../assess-security/command-error.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { scanFlags } from '../lib/parse-flags.ts';
import { writeAggregates } from './aggregate.ts';
import { checkAnswers } from './check-answers.ts';
import { checkCodings } from './check-codings.ts';
import { checkLenses } from './check-lenses.ts';
import { confirmClassification } from './classification.ts';
import { checkCodebook } from './codebook.ts';
import { getCodingStatus } from './coding-status.ts';
import { collectUnthemed } from './collect-unthemed.ts';
import { checkPlan, writeCoverage } from './coverage.ts';
import { ingestAnswers } from './ingest.ts';
import { matchTestAccounts } from './match-test-accounts.ts';
import { mergeFindings, writeRefuterInput } from './merge.ts';
import { planCoding } from './plan-coding.ts';
import { prepareConversations } from './prepare-conversations.ts';
import { writeProfile } from './profile.ts';
import { writeQueue } from './queue.ts';
import { renderPlan } from './render-plan.ts';
import { renderReport } from './report.ts';
import { readReview } from './review.ts';
import {
  listPendingInputs,
  parseInputsMarkdown,
  readBriefVersion,
  readInputs,
  readJsonFile,
  readRunRecord,
  stampStage,
  TICKET_INSIGHTS_DIR,
  writeRunRecord,
} from './run-files.ts';
import { FILE_KINDS, type FileKind, RunRecordSchema, STAGE_NUMBERS } from './schemas.ts';
import { countSecondSources } from './second-source.ts';
import { tallyThemes } from './tally-themes.ts';

/** A command's JSON result. */
export type CommandResult = { ok: true } & Record<string, unknown>;

/** What a command reads from its environment. */
export interface CommandContext {
  root: string;
  now: () => Date;
}

const FLAG_NAMES = [
  'accept-untestable',
  'accept-visible',
  'batch-size',
  'brief',
  'by',
  'event',
  'file',
  'from',
  'join',
  'kind',
  'pilot-size',
  'round',
  'run-dir',
  'sample-size',
  'seed',
  'shared-size',
  'source',
  'stage',
  'template',
  'ticket-dir',
  'to',
] as const;

type FlagName = (typeof FLAG_NAMES)[number];

type ParsedFlags = ReadonlyMap<FlagName, readonly string[]>;

const BOOLEAN_FLAGS: ReadonlySet<FlagName> = new Set(['accept-untestable', 'accept-visible']);

const REPEATABLE_FLAGS: ReadonlySet<FlagName> = new Set(['join']);

const COMMAND_HANDLERS: Readonly<
  Record<string, (flags: ParsedFlags, context: CommandContext) => CommandResult | Promise<CommandResult>>
> = {
  aggregate: async (flags, context) => ({
    ok: true,
    ...(await writeAggregates({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      root: context.root,
    })),
  }),
  'check-answers': (flags, context) => {
    const { flags: raised, open } = checkAnswers({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      round: parseRound(flags),
    });
    return { ok: true, flags: raised, open };
  },
  'check-codebook': (flags, context) => ({
    ok: true,
    ...checkCodebook({ runDir: resolveRunDir(flags, context), source: readRequired(flags, 'source') }),
  }),
  'check-codings': (flags, context) => ({
    ok: true,
    ...checkCodings({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      file: path.resolve(context.root, readRequired(flags, 'file')),
    }),
  }),
  'check-lenses': (flags, context) => ({ ok: true, ...checkLenses(resolveRunDir(flags, context)) }),
  'check-plan': (flags, context) => ({
    ok: true,
    ...checkPlan({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      round: parseRound(flags),
    }),
  }),
  'check-refutation': (flags, context) => {
    const refutations = readReview(resolveRunDir(flags, context)).map((entry) => entry.refutation);
    return { ok: true, findings: refutations.length, ...countSecondSources(refutations) };
  },
  clock: runClock,
  'coding-status': (flags, context) => ({
    ok: true,
    ...getCodingStatus({ runDir: resolveRunDir(flags, context), source: readRequired(flags, 'source') }),
  }),
  'collect-unthemed': (flags, context) => ({
    ok: true,
    ...collectUnthemed({ runDir: resolveRunDir(flags, context), source: readRequired(flags, 'source') }),
  }),
  'confirm-classification': (flags, context) => ({
    ok: true,
    ...confirmClassification({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      by: readRequired(flags, 'by'),
      now: context.now(),
    }),
  }),
  coverage: (flags, context) => ({
    ok: true,
    ...writeCoverage({
      runDir: resolveRunDir(flags, context),
      briefPath: path.resolve(context.root, readRequired(flags, 'brief')),
    }),
  }),
  ingest: (flags, context) => ({
    ok: true,
    ...ingestAnswers({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      round: parseRound(flags),
      acceptVisible: flags.has('accept-visible'),
      now: context.now(),
    }),
  }),
  'init-run': runInitRun,
  'locate-run': runLocateRun,
  'match-test-accounts': async (flags, context) => ({
    ok: true,
    ...(await matchTestAccounts({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      root: context.root,
    })),
  }),
  merge: (flags, context) => {
    const joins = (flags.get('join') ?? []).map((value) => value.split(',').map((id) => id.trim()));
    const findings = mergeFindings({
      runDir: resolveRunDir(flags, context),
      joins,
      acceptUntestable: flags.has('accept-untestable'),
    });
    return {
      ok: true,
      findings: findings.length,
      joined: findings.filter((finding) => finding.sources.length > 1).length,
    };
  },
  'plan-coding': (flags, context) => ({
    ok: true,
    ...planCoding({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      batchSize: flags.get('batch-size')?.[0],
      pilotSize: flags.get('pilot-size')?.[0],
      sharedSize: flags.get('shared-size')?.[0],
    }),
  }),
  'prepare-conversations': (flags, context) => ({
    ok: true,
    ...prepareConversations({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      from: readRequired(flags, 'from'),
      to: readRequired(flags, 'to'),
      sampleSize: flags.get('sample-size')?.[0],
      seed: flags.get('seed')?.[0],
      root: context.root,
      now: context.now(),
    }),
  }),
  profile: async (flags, context) => ({
    ok: true,
    ...(await writeProfile({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      root: context.root,
      now: context.now(),
    })),
  }),
  queue: (flags, context) => {
    const runDir = resolveRunDir(flags, context);
    return { ok: true, path: path.join(runDir, 'queue.md'), ...writeQueue(runDir) };
  },
  'refuter-input': (flags, context) => {
    const runDir = resolveRunDir(flags, context);
    return { ok: true, path: path.join(runDir, 'refuter-input.json'), findings: writeRefuterInput(runDir) };
  },
  'render-plan': (flags, context) => ({
    ok: true,
    ...renderPlan({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      round: parseRound(flags),
    }),
  }),
  report: (flags, context) => ({
    ok: true,
    ...renderReport({
      runDir: resolveRunDir(flags, context),
      templatePath: path.resolve(context.root, readRequired(flags, 'template')),
      briefPath: path.resolve(context.root, readRequired(flags, 'brief')),
      now: context.now(),
    }),
  }),
  schema: (flags) => {
    const kind = parseKind(readRequired(flags, 'kind'));
    return { ok: true, kind, schema: z.toJSONSchema(FILE_KINDS[kind], { io: 'input' }) };
  },
  'tally-themes': (flags, context) => ({
    ok: true,
    ...tallyThemes({
      runDir: resolveRunDir(flags, context),
      source: readRequired(flags, 'source'),
      now: context.now(),
    }),
  }),
  validate: runValidate,
};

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

// region | Helpers

/** Parses `--kind` as a file kind. */
function parseKind(value: string): FileKind {
  const kind = Object.keys(FILE_KINDS).find((candidate): candidate is FileKind => candidate === value);
  if (kind === undefined) {
    throw new CommandError(
      'invalid-args',
      `--kind expects one of ${Object.keys(FILE_KINDS).join(', ')}, got "${value}"`,
    );
  }
  return kind;
}

/** Scans the command's flags, refusing a positional argument and a repeated single-value flag. */
function parseFlags(argv: readonly string[]): ParsedFlags {
  let scanned;
  try {
    scanned = scanFlags(
      argv,
      FLAG_NAMES.map((name) => ({ name, takesValue: !BOOLEAN_FLAGS.has(name) })),
    );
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

/** Parses `--round` as a positive integer. */
function parseRound(flags: ParsedFlags): number {
  const value = readRequired(flags, 'round');
  const round = Number(value);
  if (!Number.isSafeInteger(round) || round < 1) {
    throw new CommandError('invalid-args', `--round expects a positive integer, got "${value}"`);
  }
  return round;
}

/** Reads a flag's single value, refusing its absence. */
function readRequired(flags: ParsedFlags, name: FlagName): string {
  const value = flags.get(name)?.[0];
  if (value === undefined || value === '') throw new CommandError('invalid-args', `--${name} is required`);
  return value;
}

/** Throws while stage 0 has not settled a context item or a relay source's message limit, naming each one. */
function requireSettledInputs(runDir: string): void {
  const { items, messageLimits } = listPendingInputs(readInputs(runDir));
  const unsettled = [
    ...items.map((item) => `the context item ${item}`),
    ...messageLimits.map((source) => `the message limit of the relay source "${source}"`),
  ];
  if (unsettled.length > 0) {
    throw new CommandError(
      'pending-inputs',
      `stage 0 cannot end while inputs.md leaves pending: ${unsettled.join('; ')}`,
    );
  }
}

/** Resolves `--run-dir` against the working directory. */
function resolveRunDir(flags: ParsedFlags, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, 'run-dir'));
}

/** Stamps the start or the end of `--stage` into the run record. */
function runClock(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const stageValue = readRequired(flags, 'stage');
  const stage = STAGE_NUMBERS.find((candidate) => candidate === stageValue);
  if (stage === undefined) throw new CommandError('invalid-args', `--stage expects 0 to 6, got "${stageValue}"`);
  const event = readRequired(flags, 'event');
  if (event !== 'start' && event !== 'end') {
    throw new CommandError('invalid-args', `--event expects start or end, got "${event}"`);
  }
  if (stage === '0' && event === 'end') requireSettledInputs(runDir);
  const now = context.now();
  writeRunRecord(runDir, stampStage(readRunRecord(runDir), stage, event, now));
  return { ok: true, stage, event, time: now.toISOString() };
}

/** Creates a run directory with its run record, refusing a directory that already has one. */
function runInitRun(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  if (existsSync(path.join(runDir, 'run.json'))) {
    throw new CommandError('run-exists', `${runDir} already contains a run record`);
  }
  const briefVersion = readBriefVersion(path.resolve(context.root, readRequired(flags, 'brief')));
  for (const subdirectory of ['lenses', 'relay']) mkdirSync(path.join(runDir, subdirectory), { recursive: true });
  writeRunRecord(runDir, { briefVersion, createdAt: context.now().toISOString(), stages: {} });
  return { ok: true, runDir, briefVersion };
}

/** Finds the newest run under the ticket directory whose run record does not record a report. */
function runLocateRun(flags: ParsedFlags, context: CommandContext): CommandResult {
  const insightsDir = path.join(path.resolve(context.root, readRequired(flags, 'ticket-dir')), TICKET_INSIGHTS_DIR);
  const runs = existsSync(insightsDir)
    ? readdirSync(insightsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(path.join(insightsDir, entry.name, 'run.json')))
        .map((entry) => entry.name)
        .toSorted()
        .toReversed()
    : [];
  const newest = runs[0];
  if (newest === undefined) return { ok: true, found: false, runDir: null, finished: false };
  const runDir = path.join(insightsDir, newest);
  const record = readJsonFile(path.join(runDir, 'run.json'), RunRecordSchema, 'missing-run');
  return { ok: true, found: true, runDir, finished: record.report !== undefined };
}

/**
 * Validates a file against its kind's schema; `inputs` reads the fenced yaml block of `inputs.md`, and also reports
 * what stage 0 has not settled.
 */
function runValidate(flags: ParsedFlags, context: CommandContext): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  const file = path.resolve(context.root, readRequired(flags, 'file'));
  if (kind === 'inputs') {
    if (!existsSync(file)) throw new CommandError('invalid-args', `${file} does not exist`);
    const pending = listPendingInputs(parseInputsMarkdown(readFileSync(file, 'utf8'), file));
    return { ok: true, kind, file, pending };
  }
  readJsonFile(file, FILE_KINDS[kind], 'invalid-args');
  return { ok: true, kind, file };
}

// endregion | Helpers

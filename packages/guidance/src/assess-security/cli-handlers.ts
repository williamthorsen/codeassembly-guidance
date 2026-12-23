/** The handlers that adapt the parsed flags of each command to the function that runs it, and the flags' resolvers. */
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { listSecrets, runBaseline } from './baseline.ts';
import { validateChallenge } from './challenge-input.ts';
import type { CommandContext, CommandResult } from './cli.ts';
import { CommandError } from './command-error.ts';
import { convertRun } from './convert.ts';
import { validateDeliverableReview } from './deliverable-review.ts';
import { disposeLead } from './dispose.ts';
import { exportTree } from './export-tree.ts';
import { FILE_KINDS, type FileKind } from './file-kinds.ts';
import {
  type FlagName,
  type ParsedFlags,
  parseKind,
  parseLineNumber,
  parsePurpose,
  parseStage,
  readRequired,
  readSingle,
} from './flags.ts';
import { findFlaggedLines, showMasked } from './masked-view.ts';
import { runPreflight } from './preflight.ts';
import { readInput } from './read-input.ts';
import { validateReadingGuide } from './reading-guide-input.ts';
import { appendRecord, checkPredecessor } from './records.ts';
import { HELPER } from './records-seal.ts';
import { DEFAULT_RULES_DIR_SEGMENTS } from './rules-manifest.ts';
import { initRun, locateRun } from './run-location.ts';
import { readRunRecord, requireExport, stampStage, updateRunRecord } from './run-record.ts';
import { RECORDS_BRIEF_VERSION } from './schemas.ts';
import { stageSemgrepRules } from './stage-rules.ts';
import { SCANNER_NAMES } from './tools.ts';

/** The directory that holds osv-scanner's offline databases when `--cache-dir` is not given. */
export const DEFAULT_CACHE_DIR = path.join(os.tmpdir(), 'assess-security', 'osv-db');

/** Runs the stage 1 scanners over the exported tree and records each one in the run record. */
export function runBaselineCommand(flags: ParsedFlags, context: CommandContext): CommandResult {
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
export function runClock(flags: ParsedFlags, context: CommandContext): CommandResult {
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
export function runConvert(flags: ParsedFlags, context: CommandContext): CommandResult {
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
export function runDisposeLead(flags: ParsedFlags, context: CommandContext): CommandResult {
  const runDir = resolveRunDir(flags, context);
  const result = disposeLead(runDir, readRunRecord(runDir), readRequired(flags, 'id'), readRequired(flags, 'reason'));
  return { ok: true, id: result.id, tool: result.tool, disposition: result.disposition };
}

/** Exports the scoped tree at `--commit` into `--out`, outside the run directory, and records it in the run record. */
export function runExport(flags: ParsedFlags, context: CommandContext): CommandResult {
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
export function runInitRun(flags: ParsedFlags, context: CommandContext): CommandResult {
  const ticketDir = readSingle(flags, 'ticket-dir');
  const kb = readSingle(flags, 'kb');
  const kbPath = readSingle(flags, 'kb-path');
  const result = initRun(
    {
      runDir: resolveRunDir(flags, context),
      brief: resolveRequiredPath(flags, 'brief', context),
      ...(ticketDir !== undefined && { ticketDir: path.resolve(context.root, ticketDir) }),
      ...(kb !== undefined && { kb }),
      ...(kbPath !== undefined && { kbPath: path.resolve(context.root, kbPath) }),
    },
    context.files,
  );
  return { ok: true, ...result };
}

/** Reports a ticket directory's newest run, local or through a pointer, or a named run, and whether it can resume. */
export function runLocateRun(flags: ParsedFlags, context: CommandContext): CommandResult {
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
export function runPreflightCommand(flags: ParsedFlags, context: CommandContext): CommandResult {
  const root = path.resolve(context.root, readSingle(flags, 'root') ?? '.');
  const report = runPreflight(
    {
      root,
      home: context.home,
      rulesDir: resolveRulesDir(flags, context),
      chrome: resolveOptionalPath(flags, 'chrome', context),
      browser: context.browser,
    },
    context.scan,
  );
  return { ok: true, ...report };
}

/** Prints the JSON Schema of the `--kind` file. */
export function runSchema(flags: ParsedFlags): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  return { ok: true, kind, schema: z.toJSONSchema(FILE_KINDS[kind]) };
}

/**
 * Prints a range of lines of an exported file with its literals, secrets, and personal data masked, and the facts of
 * each flagged line's values.
 */
export function runShow(flags: ParsedFlags, context: CommandContext): CommandResult {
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
export function runStageRules(flags: ParsedFlags, context: CommandContext): CommandResult {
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
 * Checks `--file` against the schema of the `--kind` file, and a challenge, a reading guide, or a deliverable review
 * against its `--batch`.
 */
export function runValidate(flags: ParsedFlags, context: CommandContext): CommandResult {
  const kind = parseKind(readRequired(flags, 'kind'));
  const file = path.resolve(context.root, readRequired(flags, 'file'));
  const batch = readSingle(flags, 'batch');
  const validate = BATCH_VALIDATORS[kind];
  if (validate !== undefined) {
    if (batch === undefined) throw new CommandError('invalid-args', `--kind ${kind} needs --batch`);
    validate(file, path.resolve(context.root, batch));
    return { ok: true, kind, file };
  }
  if (batch !== undefined) {
    throw new CommandError(
      'invalid-args',
      '--batch applies to --kind challenge, --kind reading-guide, and --kind deliverable-review only',
    );
  }
  readInput(file, FILE_KINDS[kind]);
  return { ok: true, kind, file };
}

/** Resolves an optional path flag against the context's root, refusing an empty value as `invalid-args`. */
export function resolveOptionalPath(flags: ParsedFlags, name: FlagName, context: CommandContext): string | undefined {
  const value = readSingle(flags, name);
  if (value === '') throw new CommandError('invalid-args', `--${name} may not be empty`);
  return value === undefined ? undefined : path.resolve(context.root, value);
}

/** Resolves the optional `--out` against the context's root. */
export function resolveOut(flags: ParsedFlags, context: CommandContext): string | undefined {
  const out = readSingle(flags, 'out');
  if (out === '') throw new CommandError('invalid-args', '--out may not be empty');
  return out === undefined ? undefined : path.resolve(context.root, out);
}

/** Resolves a required path flag against the context's root. */
export function resolveRequiredPath(flags: ParsedFlags, name: FlagName, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, name));
}

/** Resolves the required `--run-dir` against the context's root. */
export function resolveRunDir(flags: ParsedFlags, context: CommandContext): string {
  return path.resolve(context.root, readRequired(flags, 'run-dir'));
}

// region | Helpers

/** The kinds that `validate` also checks against the input of `--batch`, each with its check. */
const BATCH_VALIDATORS: Partial<Record<FileKind, (file: string, batch: string) => void>> = {
  challenge: validateChallenge,
  'deliverable-review': validateDeliverableReview,
  'reading-guide': validateReadingGuide,
};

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

/** Resolves `--rules-dir` against the context's root, or returns the standing ruleset's directory. */
function resolveRulesDir(flags: ParsedFlags, context: CommandContext): string {
  const rulesDir = readSingle(flags, 'rules-dir');
  if (rulesDir === '') throw new CommandError('invalid-args', '--rules-dir may not be empty');
  return rulesDir === undefined
    ? path.join(context.home, ...DEFAULT_RULES_DIR_SEGMENTS)
    : path.resolve(context.root, rulesDir);
}

// endregion | Helpers

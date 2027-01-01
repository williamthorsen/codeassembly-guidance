/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard. */
/* eslint unicorn/no-process-exit: off -- same as above. */
/**
 * CLI entry for the prose sweep.
 *
 * Three commands. `detect` (the default) sweeps, batches, and reports; `record` folds one run's outcome into the
 * repository's record and is the only command that writes it; `probe` reports a clone's record to the assessment
 * ledger's `rank` in the ledger's probe shape. Positional arguments narrow the sweep to the files that they name or
 * contain; with none, the sweep covers the whole repository.
 *
 * When the invocation does not declare any unit, `detect` runs the reduced-object-relative detector alone and does not
 * read the record, which keeps the pre-rules invocation stable. A rule cannot be named without its unit, so an
 * invocation that does not name any rule declares a unit only when it names one on its own. Coverage and rejections
 * are keyed on each rule's sweep version; a unit's version is read only to convert a record written before rules were
 * versioned.
 *
 * JSON on stdout is the only output: The human-readable report is the agent's, composed once each candidate has been
 * adjudicated. The helper does not revise any prose. The agent applies repairs with its own editing tool, which keeps
 * one write path and leaves the harness its file tracking.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { planBatches } from './batch.ts';
import { collectProse, NotARepositoryError } from './collect-prose.ts';
import { extractFileProse } from './extract-prose.ts';
import { realGit, type ReviseProseGit } from './git.ts';
import { hashFileProse } from './hash-prose.ts';
import { parseArgs, stripCommand } from './parse-args.ts';
import { parseRecord, parseRunFold, RECORD_PATH } from './parse-record.ts';
import { type ProbeCommandResult, runProbe } from './probe.ts';
import {
  applyRejections,
  composeRecord,
  containsPhrase,
  listUnsweptRules,
  seedFiles,
  selectPriorRejections,
  stringifyRecord,
} from './record.ts';
import { detectRules, isRuleId } from './rules.ts';
import { buildArgVersions, selectRuleVersions } from './sweep-versions.ts';
import type {
  Batch,
  Candidate,
  CandidateSummary,
  DetectResult,
  FileCount,
  NamedRule,
  ParsedArgs,
  ProseRecord,
  RecordedRejection,
  RecordResult,
  RuleId,
  RunFold,
  SiteText,
  SkipReason,
  SubjectShape,
  SweepVersions,
} from './types.ts';

/** What an invocation that does not declare any unit reads in place of the repository's record. */
const EMPTY_RECORD: ProseRecord = { rules: {}, rejections: [] };

/** What an invocation that does not name any rule detects, which is what the pre-rules skill still calls. */
const LEGACY_RULES: ReadonlyArray<RuleId> = ['reduced-object-relative'];

/** Executes the helper from `process.argv` and writes the JSON result to stdout. */
async function main(): Promise<void> {
  try {
    const argv = process.argv.slice(2);
    if (argv[0] === '--help' || argv[0] === '-h') {
      process.stdout.write(buildHelp());
      return;
    }
    if (argv[0] === 'probe') {
      writeProbeResult(await runProbe({ argv: argv.slice(1), readStdin, readFile: readOptionalFile }));
      return;
    }
    const result =
      argv[0] === 'record'
        ? await runRecord({ foldJson: await readStdin(), root: process.cwd() })
        : await runDetect({ argv: stripCommand(argv), root: process.cwd() });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    // The helper's contract is exit 0 with a structured `{ ok: false, ... }` for recoverable failures.
  } catch (error) {
    process.stderr.write(`revise-prose: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'revise-prose')) {
  await main();
}

/**
 * Runs a sweep end to end: parses args, collects prose, detects every named rule's candidates, applies the record,
 * decides the versioned rules that each file still needs, plans the batches left to adjudicate so that a batch's files
 * need the same rules, and narrows the candidates and rejections to what those batches apply. A run that does not
 * version any rule reports every batch. Invalid args, a root outside a git working tree, and a malformed record all
 * become structured `{ ok: false, ... }` results; anything else propagates to `main`'s try/catch.
 *
 * @internal - Exported to allow testing.
 */
export async function runDetect(
  input: {
    argv: readonly string[];
    root: string;
    home?: string;
  },
  git: ReviseProseGit = realGit,
): Promise<DetectResult> {
  let args: ParsedArgs;
  try {
    args = parseArgs(input.argv);
  } catch (error) {
    return { ok: false, error: 'invalid-args', message: describeError(error) };
  }

  const versions = buildArgVersions(args);
  const ruleVersions = selectRuleVersions(versions);

  // Read only when a unit is declared: With none, the invocation does not have any version against which to compare
  // coverage or a rejection, and a malformed record would otherwise fail an invocation that never consults it.
  let record: ProseRecord = EMPTY_RECORD;
  if (args.units.size > 0) {
    try {
      record = readRecordFile(input.root, versions);
    } catch (error) {
      return { ok: false, error: 'invalid-record', message: describeError(error) };
    }
  }

  try {
    const { scannedFiles, skipped, spans } = await collectProse({
      root: input.root,
      paths: args.paths,
      git,
      ...(input.home !== undefined && { home: input.home }),
    });

    // Seed only a record that was read: Coverage is asked about the scanned files alone, so their hashes suffice.
    const hashes = hashFileProse(spans, scannedFiles);
    if (args.units.size > 0) record = seedFiles(record, hashes);

    const rules = args.rules.length === 0 ? LEGACY_RULES : selectDetectorRules(args.rules);
    const detected = detectRules(spans, rules);
    const applied = args.units.size === 0 ? detected : applyRejections(detected, record, ruleVersions);

    const unswept = new Map(
      scannedFiles.map(({ file }) => [
        file,
        args.resweep
          ? ruleVersions.keys().toArray().toSorted()
          : listUnsweptRules(record, ruleVersions, isRuleId, file, hashes.get(file)).toSorted(),
      ]),
    );

    // Link files only through a site that the run adjudicates: A copy of a sentence in a file that the record covers
    // under its rule keeps its settled verdict, so it does not need the same adjudicator as the copies swept now.
    const isAdjudicated = buildFileScope(unswept, ruleVersions);
    const linking = applied.filter((candidate) => isAdjudicated(candidate));
    const planned = planBatches({ files: scannedFiles, candidates: linking, budget: args.budget, unswept });
    const batches = planned.filter((batch) => ruleVersions.size === 0 || batch.unswept.length > 0);

    const isInScope = buildBatchScope(batches, ruleVersions);
    const candidates = applied.filter((candidate) => isInScope(candidate));
    const rejections = selectPriorRejections(
      record,
      ruleVersions,
      scannedFiles.map((scanned) => scanned.file),
    ).filter((rejection) => isInScope(rejection));

    return {
      ok: true,
      root: input.root,
      candidates,
      rejections,
      batches,
      rules: {
        detected: rules.toSorted(),
        undetected: args.rules
          .map((named) => named.rule)
          .filter((rule) => !isRuleId(rule))
          .toSorted(),
      },
      summary: summarize({ candidates, scanned: scannedFiles.length, skipped, batches, planned }),
    };
  } catch (error) {
    if (error instanceof NotARepositoryError) {
      return { ok: false, error: 'not-a-repository', message: error.message };
    }
    throw error;
  }
}

/**
 * Folds one run's outcome into the repository's record and writes it. A rule's coverage records whether the helper has
 * its detector, which is what lets a detector added later run over files already covered. The command hashes the prose
 * of each file under the run's roots, and looks for a prior rejection's site, in the file as it is when the command
 * runs. A record written before files were hashed is first seeded from the whole repository, since the rules that the
 * run did not sweep can cover files outside its roots.
 *
 * @internal - Exported to allow testing.
 */
export async function runRecord(
  input: { foldJson: string; root: string; home?: string },
  git: ReviseProseGit = realGit,
): Promise<RecordResult> {
  let record: ProseRecord;
  try {
    const fold = parseRunFold(input.foldJson);
    const prior = readRecordFile(input.root, buildFoldVersions(fold));
    const runPaths = fold.roots.includes('.') ? [] : fold.roots;
    const hashes = await hashProseUnder({ ...input, paths: runPaths }, git);
    const seeded =
      prior.files === undefined
        ? seedFiles(prior, runPaths.length === 0 ? hashes : await hashProseUnder({ ...input, paths: [] }, git))
        : prior;
    record = composeRecord(seeded, fold, buildSitePredicate(input.root), isRuleId, hashes);
  } catch (error) {
    if (error instanceof NotARepositoryError) {
      return { ok: false, error: 'not-a-repository', message: error.message };
    }
    return { ok: false, error: 'invalid-record', message: describeError(error) };
  }

  const absolute = path.join(input.root, RECORD_PATH);
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, stringifyRecord(record), 'utf8');

  return { ok: true, path: RECORD_PATH, rules: Object.keys(record.rules).length, rejections: record.rejections.length };
}

// region | Helpers

/** Returns the usage text that `--help` prints, naming each command. */
function buildHelp(): string {
  return [
    "revise-prose: sweep a repository's prose against the rules that the skill names, and keep its sweep record",
    '',
    'Usage:',
    '  revise-prose [detect] [--unit <name>=<version>]... [--rule <name>[@<version>]=<unit>]... [--batch-budget <bytes>]',
    '               [--resweep] [<path>...]',
    '  revise-prose record < fold.json',
    '  revise-prose probe --skill-doc <path> < request.json',
    '',
    'Commands:',
    '  detect   Sweep, batch, and report the candidates as JSON (the default)',
    "  record   Fold one run's outcome, read on stdin, into .agents/revise-prose.yaml",
    "  probe    Report the sweep record to the assessment ledger's rank command; `probe --help` describes it",
    '',
    'Options:',
    '  -h, --help   Print this help',
    '',
  ].join('\n');
}

/**
 * Builds the predicate that decides whether a site belongs to a reported batch: Its file is in one, and that batch
 * applies its rule, which is either unswept there or not versioned by the run.
 */
function buildBatchScope(
  batches: readonly Batch[],
  ruleVersions: ReadonlyMap<string, string>,
): (site: { file: string; rule: string }) => boolean {
  const unsweptByFile = new Map<string, ReadonlySet<string>>();
  for (const batch of batches) {
    const unswept = new Set(batch.unswept);
    for (const file of batch.files) unsweptByFile.set(file, unswept);
  }

  return (site) => {
    const unswept = unsweptByFile.get(site.file);
    return unswept !== undefined && (unswept.has(site.rule) || !ruleVersions.has(site.rule));
  };
}

/**
 * Builds the predicate that decides whether a site is adjudicated in its own file: The file still needs a versioned
 * rule, or the run does not version any, and the site's rule is either unswept there or not versioned by the run.
 */
function buildFileScope(
  unswept: ReadonlyMap<string, readonly string[]>,
  ruleVersions: ReadonlyMap<string, string>,
): (site: { file: string; rule: string }) => boolean {
  return (site) => {
    const rules = unswept.get(site.file) ?? [];
    const isPlanned = ruleVersions.size === 0 || rules.length > 0;
    return isPlanned && (rules.includes(site.rule) || !ruleVersions.has(site.rule));
  };
}

/** Builds the versions that a fold contains. */
function buildFoldVersions(fold: RunFold): SweepVersions {
  return { units: new Map(Object.entries(fold.units)), rules: new Map(Object.entries(fold.rules)) };
}

/**
 * Builds the predicate with which `record` decides whether a rejection's site still exists, reading each file at most
 * once. The predicate does not find any site in a file that it cannot read.
 */
function buildSitePredicate(root: string): (rejection: RecordedRejection) => boolean {
  const texts = new Map<string, SiteText | undefined>();

  return (rejection) => {
    if (!texts.has(rejection.file)) texts.set(rejection.file, readSiteText(root, rejection.file));
    const text = texts.get(rejection.file);
    return text !== undefined && containsPhrase(text, rejection.phrase);
  };
}

/** Hashes the prose of each file that a sweep of `paths` would read, an empty list covering the repository. */
async function hashProseUnder(
  input: { root: string; paths: readonly string[]; home?: string },
  git: ReviseProseGit,
): Promise<ReadonlyMap<string, string>> {
  const { scannedFiles, spans } = await collectProse({
    root: input.root,
    paths: input.paths,
    git,
    ...(input.home !== undefined && { home: input.home }),
  });
  return hashFileProse(spans, scannedFiles);
}

/** Reads a file, or returns undefined when it cannot be read. */
function readOptionalFile(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** Reads the repository's record, treating an absent file as the empty record and converting a legacy one. */
function readRecordFile(root: string, versions: SweepVersions): ProseRecord {
  let content: string;
  try {
    content = readFileSync(path.join(root, RECORD_PATH), 'utf8');
  } catch {
    return { rules: {}, rejections: [] };
  }
  return parseRecord(content, versions);
}

/** Reads one repository file's content and extracted prose, or returns undefined if the file cannot be read. */
function readSiteText(root: string, file: string): SiteText | undefined {
  let content: string;
  try {
    content = readFileSync(path.join(root, file), 'utf8');
  } catch {
    return undefined;
  }

  const prose = extractFileProse({ file, content })
    .map((span) => span.text)
    .join('\n');
  return { prose, content };
}

/** Reads standard input to EOF, which is how the `record` command receives the run's fold. */
async function readStdin(): Promise<string> {
  const chunks: Uint8Array[] = [];
  // The stream yields `any`, so each chunk is narrowed rather than asserted: A chunk is a string when an
  // encoding is set.
  for await (const chunk of process.stdin) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk), 'utf8'));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Returns the named rules for which the helper has a detector. */
function selectDetectorRules(rules: readonly NamedRule[]): RuleId[] {
  return rules.map((named) => named.rule).filter(isRuleId);
}

/**
 * Counts a candidate set by file, by rule, and by shape, alongside how many files the sweep read, how many it
 * excluded, and how many batches the record let it skip. A whole-repository sweep can return more candidates than one
 * adjudication pass affords, and these counts are what a caller reads to narrow the next run before running it.
 * The skip counts keep an exclusion visible: A file never opened by the sweep would otherwise leave the report looking
 * clean.
 */
function summarize(input: {
  candidates: readonly Candidate[];
  scanned: number;
  skipped: Readonly<Record<SkipReason, number>>;
  batches: readonly Batch[];
  planned: readonly Batch[];
}): CandidateSummary {
  const counts = new Map<string, number>();
  // Keyed in the order the rulebook ranks the shapes.
  const byShape: Record<SubjectShape, number> = { quantified: 0, definite: 0, bare: 0, pronoun: 0 };
  const byRule: Record<RuleId, number> = {
    apostrophes: 0,
    'em-dash': 0,
    'negative-quantifier': 0,
    'overused-word': 0,
    'reduced-object-relative': 0,
    'second-person': 0,
    so: 0,
    where: 0,
  };

  for (const candidate of input.candidates) {
    counts.set(candidate.file, (counts.get(candidate.file) ?? 0) + 1);
    byRule[candidate.rule] += 1;
    if (candidate.rule === 'reduced-object-relative') byShape[candidate.shape] += 1;
  }

  const byFile: FileCount[] = [...counts]
    .map(([file, count]) => ({ file, count }))
    .toSorted((a, b) => b.count - a.count || a.file.localeCompare(b.file));

  return {
    total: input.candidates.length,
    filesScanned: input.scanned,
    filesSkipped: input.skipped,
    batchesPlanned: input.planned.length,
    batchesSkipped: input.planned.length - input.batches.length,
    stale: input.candidates.filter((candidate) => candidate.stale === true).length,
    byFile,
    byRule,
    byShape,
  };
}

/** Writes a probe result: its output or help to stdout, or its failure to stderr with the failure's exit code. */
function writeProbeResult(result: ProbeCommandResult): void {
  if (result.kind === 'failure') {
    process.stderr.write(`revise-prose probe: ${result.message}\n`);
    process.exitCode = result.exitCode;
    return;
  }
  process.stdout.write(result.kind === 'help' ? result.text : `${JSON.stringify(result.output)}\n`);
}

// endregion | Helpers

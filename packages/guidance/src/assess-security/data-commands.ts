/** The stage 3 and 4 commands, which turn the lens reports into coverage, merged findings, and the refuter's input. */
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { foldChain, parseFindingNumber, readChain } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { computeCoverage } from './coverage.ts';
import { disposeLead } from './dispose.ts';
import { type ParsedFlags, parseReadingDepth, readRequired } from './flags.ts';
import { readLenses } from './lens-entries.ts';
import { LENS_REPORTS_DIR, readLensReports } from './lens-reports.ts';
import { mergeFindings, planDismissals } from './merge.ts';
import { buildObservations } from './observations.ts';
import { readInput } from './read-input.ts';
import { appendRecords } from './records.ts';
import { readRunRecords } from './records-file.ts';
import { buildRefuterInput } from './refuter-input.ts';
import { buildFinding, type ReportFinding } from './report.ts';
import { readRunRecord, requireExport, RUN_RECORD_FILE, updateRunRecord } from './run-record.ts';
import {
  type EarlierFinding,
  type EarlierFindingsFile,
  MergedFileSchema,
  RECORDS_BRIEF_VERSION,
  type ResolvedDisposition,
  type RunRecord,
  type ScoredSeverity,
} from './schemas.ts';
import { buildTraceGroups, TRACE_INPUT_DIR } from './trace-input.ts';

/** A command's success payload. */
export type CommandSuccess = { ok: true } & Record<string, unknown>;

/** The file, inside a retest's run directory, into which `earlier-run` saves the earlier run's final findings. */
export const EARLIER_FINDINGS_FILE = 'earlier-findings.json';

/** The file, inside the run directory, into which `merge` writes the merged findings. */
export const MERGED_FILE = 'merged.json';

/** The directory, inside the run directory, that holds the lens agents' batch lists. */
const BATCHES_DIR = 'batches';

/** The file, inside the run directory, into which `refuter-input` writes the refuter's input. */
export const REFUTER_INPUT_FILE = 'refuter-input.json';

/** Computes coverage over the lens reports and replaces the run record's coverage section. */
export function runCoverage(runDir: string): CommandSuccess {
  const exported = requireExport(readRunRecord(runDir));
  const coverage = computeCoverage(exported, readLensReports(runDir));
  const record = updateRunRecord(runDir, (current) => ({ ...current, coverage }));
  const excludedFilesByReason = { link: 0, lockfile: 0, binary: 0 };
  for (const { reason } of coverage.excluded) excludedFilesByReason[reason] += 1;
  return {
    ok: true,
    purpose: record.purpose ?? null,
    counts: {
      reports: coverage.reports.length,
      ...coverage.counts,
      unreadFiles: coverage.counts.readableFiles - coverage.counts.filesRead,
      excludedFilesByReason,
    },
    complete: coverage.complete,
    readingDepth: record.readingDepth?.depth ?? 'full',
    groups: coverage.groups.map(({ directory, files }) => ({ directory, count: files.length })),
  };
}

/**
 * Records the finished run that a retest follows up: the IDs of its final findings, which `merge --carry` may give to
 * the retest's items, and the highest number among its merged items, after which `merge` numbers the rest. It saves
 * each final finding, with its category taken from the lens files beside `brief`, to `earlier-findings.json`, so that
 * the retest does not read the earlier run's directory again. It is refused once the run has merged, and refuses with
 * `unfinished-earlier-run` a run whose record has no report.
 */
export function runEarlierRun(runDir: string, earlierDir: string, brief: string): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.merge !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a merge, which numbered its items');
  }
  if (!existsSync(path.join(earlierDir, RUN_RECORD_FILE))) {
    throw new CommandError('invalid-args', `${earlierDir} does not contain a run record`);
  }
  if (existsSync(runDir) && realpathSync(earlierDir) === realpathSync(runDir)) {
    throw new CommandError('invalid-args', 'the earlier run is the run itself');
  }
  const earlier = readRunRecord(earlierDir);
  if (earlier.report === undefined || earlier.merge === undefined) {
    throw new CommandError('unfinished-earlier-run', `the run record in ${earlierDir} has no report`);
  }
  const merged = readInput(path.join(earlierDir, earlier.merge.output), MergedFileSchema);
  const finals = earlier.report.dispositions.filter(isFinalFinding);
  const findings = finals.map(({ row }) => row);
  const lastNumber = Math.max(0, ...merged.items.map(({ id }) => Number(id.slice(1))));
  const reports = readLensReports(earlierDir);
  const lenses = readLenses(reports, path.dirname(brief));
  const itemOf = new Map(merged.items.map((item) => [item.id, item]));
  const saved: EarlierFindingsFile = {
    commit: requireExport(earlier).commit,
    findings: finals.map((disposition) => {
      const item = itemOf.get(disposition.row);
      if (item === undefined) {
        throw new CommandError('invalid-input', `the earlier run's merged findings lack ${disposition.row}`);
      }
      return toEarlierFinding(buildFinding(item, disposition.severity, disposition, reports, lenses, new Map()));
    }),
  };
  mkdirSync(runDir, { recursive: true });
  writeFileSync(path.join(runDir, EARLIER_FINDINGS_FILE), `${JSON.stringify(saved, null, 2)}\n`, 'utf8');
  const earlierRun = { runDir: earlierDir, findings, lastNumber, findingsFile: EARLIER_FINDINGS_FILE };
  updateRunRecord(runDir, (current) => ({ ...current, earlierRun }));
  return { ok: true, ...earlierRun };
}

/**
 * Merges the lens reports' findings into `merged.json`, marks the leads that the reports dismiss, and in a run begun
 * under brief 15 or later records an observation per merged item, reading the lens files beside `options.brief`. It
 * first replaces the run record's coverage section, and refuses with `incomplete-coverage` a review whose coverage is
 * incomplete unless the record has a risk-based reading depth.
 */
export function runMerge(
  runDir: string,
  flags: ParsedFlags,
  options: { brief: string | undefined; now: Date },
): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.merge !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a merge; use a new run directory');
  }
  const lensDir = readLensDir(record, options.brief);
  const decisions = {
    join: parseGroups(flags.get('join')),
    keepApart: parseGroups(flags.get('keep-apart')),
  };
  const reports = readLensReports(runDir);
  const coverage = computeCoverage(requireExport(record), reports);
  updateRunRecord(runDir, (current) => ({ ...current, coverage }));
  if (!coverage.complete && (record.purpose ?? 'review') === 'review' && record.readingDepth?.depth !== 'risk-based') {
    throw new CommandError(
      'incomplete-coverage',
      'a review at full reading depth needs complete coverage before its merge; see `coverage`',
      { groups: coverage.groups.map(({ directory, files }) => ({ directory, count: files.length })) },
    );
  }
  checkTraceClosure(runDir, record, flags.get('skip-trace') ?? []);
  const merged = mergeFindings(reports, decisions, findLastFindingNumber(runDir, record));
  const dismissals = planDismissals(runDir, record, reports);
  const observations =
    lensDir === undefined ? [] : buildObservations(merged.items, reports, readLenses(reports, lensDir));
  if (lensDir !== undefined) appendRecords(runDir, observations, options.now);
  for (const { id, reason } of dismissals.dismiss) disposeLead(runDir, record, id, reason);
  writeFileSync(path.join(runDir, MERGED_FILE), `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  const closedFlows = new Set(merged.items.flatMap((item) => (item.closedFlows ?? []).map(({ flow }) => flow))).size;
  const counts = { items: merged.items.length, untracedFlows: merged.untraced.length, closedFlows };
  updateRunRecord(runDir, (current) => ({ ...current, merge: { output: MERGED_FILE, counts, decisions } }));
  return {
    ok: true,
    output: MERGED_FILE,
    counts,
    observations: observations.length,
    joined: merged.items.filter((item) => item.sources.length > 1).map(({ id, sources }) => ({ id, sources })),
    leads: { dismissed: dismissals.dismiss.map(({ id }) => id), skipped: dismissals.skipped },
  };
}

/**
 * Records the reviewer's reading depth, with its reason, in the run record. It is refused once the run has merged,
 * because a run whose merge depended on a risk-based depth cannot merge again at `full`.
 */
export function runReadingDepth(runDir: string, flags: ParsedFlags): CommandSuccess {
  const depth = parseReadingDepth(readRequired(flags, 'depth'));
  const reason = readRequired(flags, 'reason');
  const reviewer = readRequired(flags, 'reviewer');
  const record = readRunRecord(runDir);
  requireExport(record);
  if (record.merge !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a merge, which used the recorded depth');
  }
  const updated = updateRunRecord(runDir, (current) => ({ ...current, readingDepth: { depth, reason, reviewer } }));
  const { coverage } = updated;
  return {
    ok: true,
    purpose: updated.purpose ?? null,
    depth,
    reason,
    reviewer,
    coverage:
      coverage === undefined
        ? null
        : {
            complete: coverage.complete,
            counts: { unreadFiles: coverage.counts.readableFiles - coverage.counts.filesRead },
          },
  };
}

/**
 * Writes the refuter's input from `merged.json` and prints it. In a retest it is refused with `missing-match` until
 * `match` has added the carried items, so that every carried item reaches the refuter.
 */
export function runRefuterInput(runDir: string): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.merge === undefined)
    throw new CommandError('missing-merge', 'the run record has no merge; run `merge` first');
  if (record.match === undefined && isRetest(runDir, record)) {
    throw new CommandError('missing-match', 'a retest matches its items to the earlier findings first; run `match`');
  }
  if (record.refuterInput !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a refuter input; use a new run directory');
  }
  const items = buildRefuterInput(readInput(path.join(runDir, record.merge.output), MergedFileSchema));
  writeFileSync(path.join(runDir, REFUTER_INPUT_FILE), `${JSON.stringify(items, null, 2)}\n`, 'utf8');
  updateRunRecord(runDir, (current) => ({ ...current, refuterInput: { output: REFUTER_INPUT_FILE } }));
  return { ok: true, output: REFUTER_INPUT_FILE, items };
}

/**
 * Writes one input and one batch per group of closable untraced flows, records the groups and their expected closing
 * reports, and prints them. Refuses a second run and a run that has merged.
 */
export function runTraceInput(runDir: string): CommandSuccess {
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.merge !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a merge, which read the untraced flows');
  }
  if (record.traceInput !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a trace input; use a new run directory');
  }
  const { groups, ungrouped } = buildTraceGroups(readLensReports(runDir), exported.files);
  mkdirSync(path.join(runDir, TRACE_INPUT_DIR), { recursive: true });
  mkdirSync(path.join(runDir, BATCHES_DIR), { recursive: true });
  const recorded = groups.map(({ name, input, files }) => {
    const entry = {
      name,
      input: path.join(TRACE_INPUT_DIR, `${name}.json`),
      batch: path.join(BATCHES_DIR, `trace-${name}.txt`),
      output: path.join(LENS_REPORTS_DIR, `trace-${name}.json`),
      flows: input.flows.map(({ flow }) => flow),
      counts: { files: files.length },
    };
    writeFileSync(path.join(runDir, entry.input), `${JSON.stringify(input, null, 2)}\n`, 'utf8');
    writeFileSync(path.join(runDir, entry.batch), `${files.join('\n')}\n`, 'utf8');
    return entry;
  });
  updateRunRecord(runDir, (current) => ({ ...current, traceInput: { groups: recorded, ungrouped } }));
  return { ok: true, groups: recorded, ungrouped };
}

// region | Helpers

/**
 * Refuses a merge while a recorded trace-closure group lacks its closing report and `--skip-trace` does not name it,
 * and refuses a `--skip-trace` value that names no recorded group.
 */
function checkTraceClosure(runDir: string, record: RunRecord, skipped: readonly string[]): void {
  const groups = record.traceInput?.groups ?? [];
  const names = new Set(groups.map(({ name }) => name));
  const unknown = skipped.filter((name) => !names.has(name));
  if (unknown.length > 0) {
    throw new CommandError('invalid-args', `--skip-trace names no recorded trace-closure group: ${unknown.join(', ')}`);
  }
  const missing = groups
    .filter(({ name, output }) => !skipped.includes(name) && !existsSync(path.join(runDir, output)))
    .map(({ name, output }) => ({ name, output }));
  if (missing.length > 0) {
    throw new CommandError(
      'missing-trace-closure',
      'a trace-closure group has no closing report; dispatch it, or pass --skip-trace for a group that never reported',
      { groups: missing },
    );
  }
}

/**
 * Returns the highest finding number of the chain before the run, after which `merge` numbers the run's items: 0 for
 * a first review, and for a run begun before brief 15, which has no records.
 */
function findLastFindingNumber(runDir: string, record: RunRecord): number {
  if (record.briefVersion < RECORDS_BRIEF_VERSION) return 0;
  const findings = foldChain(readChain(runDir).slice(0, -1));
  return Math.max(0, ...findings.map(({ finding }) => parseFindingNumber(finding)));
}

/** Tells whether a run begun under brief 15 or later follows a predecessor, as its manifest states. */
function isRetest(runDir: string, record: RunRecord): boolean {
  if (record.briefVersion < RECORDS_BRIEF_VERSION) return false;
  const [manifest] = readRunRecords(runDir);
  return manifest?.type === 'run' && manifest.predecessor !== null;
}

/** Tells whether a resolved disposition makes its row a final finding: a finding row that keeps a severity. */
function isFinalFinding(
  disposition: ResolvedDisposition,
): disposition is ResolvedDisposition & { severity: ScoredSeverity } {
  return disposition.type === 'finding' && disposition.severity !== null;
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

/**
 * Returns the directory of the brief whose lens files a run begun under brief 15 or later reads at its merge, or
 * undefined for an earlier run, which records nothing. Such a run without `--brief` is `invalid-args`.
 */
function readLensDir(record: RunRecord, brief: string | undefined): string | undefined {
  if (record.briefVersion < RECORDS_BRIEF_VERSION) return undefined;
  if (brief === undefined) {
    throw new CommandError('invalid-args', `--brief is required in a run begun under brief ${RECORDS_BRIEF_VERSION}`);
  }
  return path.dirname(brief);
}

/** Reduces a report finding to the fields that a retest shows, with its sources' distinct fixes. */
function toEarlierFinding(finding: ReportFinding): EarlierFinding {
  const { id, label, entry, entryName, likelihood, impact, severity, condition } = finding;
  const { file, startLine, endLine, flaw, references } = finding;
  const fixes = [...new Set(finding.sources.map(({ fix }) => fix))];
  return {
    id,
    label,
    entry,
    entryName,
    likelihood,
    impact,
    severity,
    condition,
    file,
    startLine,
    endLine,
    flaw,
    fixes,
    references,
  };
}

// endregion | Helpers

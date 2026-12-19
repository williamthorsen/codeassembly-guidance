/**
 * The stage 5 and 6 commands: the review queue and the challengers' inputs from the run's state, and the report from
 * the disposed queue.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { buildChallengeBatches } from './challenge-input.ts';
import { CommandError } from './command-error.ts';
import type { CommandSuccess } from './data-commands.ts';
import { readResults } from './dispose.ts';
import type { ParsedFlags } from './flags.ts';
import {
  type ChallengeItem,
  ChallengeSchema,
  DispositionsSchema,
  type ReadingGuide,
  ReadingGuideSchema,
  RecommendationsSchema,
  RefutationSchema,
  ReportNotesSchema,
} from './input-schemas.ts';
import { readLenses } from './lens-entries.ts';
import { readLensReports } from './lens-reports.ts';
import { readEarlierMatches } from './match.ts';
import { buildQueue, isUnder, type QueueInputs, queuesUnreadFiles } from './queue.ts';
import { renderQueueHtml } from './queue-html.ts';
import { renderQueue } from './queue-markdown.ts';
import { listSensitiveFiles } from './queue-view.ts';
import { readInput } from './read-input.ts';
import { buildReadingGuideBatches, checkGuideCoverage, listGuidedFiles } from './reading-guide-input.ts';
import { buildReport, readSeverityDefinitions, renderReport, resolveDispositions } from './report.ts';
import { readReportTemplate } from './report-template.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import {
  EarlierFindingsFileSchema,
  MergedFileSchema,
  type MergeRecord,
  QueueFileSchema,
  type QueueRowType,
  type RunRecord,
} from './schemas.ts';

/** The file, inside the run directory, in which the refuter writes its verdicts. */
export const REFUTATION_FILE = 'refutation.json';

/** The file, inside the run directory, in which the run writes its recommended dispositions. */
export const RECOMMENDATIONS_FILE = 'recommendations.json';

/** The file, inside the run directory, in which the reviewer writes the dispositions. */
export const DISPOSITIONS_FILE = 'dispositions.json';

/** The file, inside the run directory, in which the run writes its stage 6 judgments. */
export const REPORT_NOTES_FILE = 'report-notes.json';

/** The file, inside the run directory, into which `report` renders the report unless `--out` names another. */
export const REPORT_FILE = 'report.md';

/** The files, inside the run directory, into which `queue` writes the queue. */
export const QUEUE_FILE = 'queue.json';
export const QUEUE_HTML_FILE = 'queue.html';
export const QUEUE_MARKDOWN_FILE = 'queue.md';

/** The directory, beside the brief, that holds the library's report templates. */
const REPORT_TEMPLATES_DIR = 'report-templates';

/** The directory, inside the run directory, that holds the challengers' inputs and outputs. */
export const CHALLENGES_DIR = 'challenges';

/** The directory, inside the run directory, that holds the reading-guide agents' inputs and outputs. */
export const READING_GUIDES_DIR = 'reading-guides';

/**
 * Writes one challenger's input per batch of the queue's finding rows into `challenges/` and records the batches,
 * refusing a second run and a finding row without a recommendation.
 */
export function runChallengeInput(runDir: string): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.queue === undefined)
    throw new CommandError('missing-queue', 'the run record has no queue; run `queue` first');
  if (record.challengeInput !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a challenge input; use a new run directory');
  }
  const queue = readInput(path.join(runDir, record.queue.output), QueueFileSchema);
  const batches = buildChallengeBatches(queue.rows).map((input, index) => {
    const number = String(index + 1).padStart(2, '0');
    return {
      input,
      file: path.join(CHALLENGES_DIR, `batch-${number}.json`),
      output: path.join(CHALLENGES_DIR, `challenge-${number}.json`),
    };
  });
  mkdirSync(path.join(runDir, CHALLENGES_DIR), { recursive: true });
  for (const { input, file } of batches) {
    writeFileSync(path.join(runDir, file), `${JSON.stringify(input, null, 2)}\n`, 'utf8');
  }
  const recorded = batches.map(({ input, file, output }) => ({
    input: file,
    output,
    counts: { rows: input.rows.length },
  }));
  updateRunRecord(runDir, (current) => ({ ...current, challengeInput: { batches: recorded } }));
  return { ok: true, batches: recorded };
}

/** Builds the review queue from the run's state and writes `queue.json`, `queue.md`, and `queue.html`. */
export function runQueue(runDir: string, flags: ParsedFlags): CommandSuccess {
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.report !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a report, which disposed of this queue');
  }
  const { merge, coverage } = requireQueueInputs(record);
  const purpose = record.purpose ?? 'review';
  const readingDepth =
    record.readingDepth === undefined
      ? undefined
      : { depth: record.readingDepth.depth, reason: record.readingDepth.reason };
  const queuesUnread = queuesUnreadFiles(purpose, readingDepth?.depth);
  if (!queuesUnread && !coverage.complete) {
    throw new CommandError(
      'incomplete-coverage',
      'a review at full reading depth needs complete coverage before its queue; see `coverage`',
    );
  }
  const sensitive = parseSensitive(flags.get('sensitive') ?? [], exported.files);
  const unreadReasons = parseUnreadReasons(flags.get('unread-reason') ?? []);
  checkUnreadReasons(
    unreadReasons,
    queuesUnread,
    coverage.groups.map(({ directory }) => directory),
  );

  const refutationFile = path.join(runDir, REFUTATION_FILE);
  if (!existsSync(refutationFile)) {
    throw new CommandError('missing-refutation', `${refutationFile} does not exist; the refuter writes it`);
  }
  const guides = readReadingGuides(runDir, record);
  const recommendationsFile = path.join(runDir, RECOMMENDATIONS_FILE);
  const hasRecommendations = existsSync(recommendationsFile);
  const merged = readInput(path.join(runDir, merge.output), MergedFileSchema);
  const queue = buildQueue({
    briefVersion: record.briefVersion,
    merged,
    refutation: readInput(refutationFile, RefutationSchema),
    results: (record.baseline?.tools ?? []).flatMap((tool) =>
      tool.output === null ? [] : readResults(path.join(runDir, tool.output)).results,
    ),
    coverage,
    exported,
    purpose,
    readingDepth,
    reports: readLensReports(runDir),
    sensitive,
    unreadReasons,
    recommendations: hasRecommendations ? readInput(recommendationsFile, RecommendationsSchema) : undefined,
    challenges: readChallenges(runDir, record),
    guides: guides === undefined ? undefined : new Map(guides.map(({ file, ...guide }) => [file, guide])),
    earlier: readEarlierFindings(runDir, record, merge),
    matches: readEarlierMatches(runDir, record, merged),
  });
  if (guides !== undefined) {
    checkGuideCoverage(guides, listGuidedFiles(queue.rows, excludedFiles(record)), `${READING_GUIDES_DIR}/`);
  }

  writeFileSync(path.join(runDir, QUEUE_FILE), `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
  writeFileSync(path.join(runDir, QUEUE_MARKDOWN_FILE), renderQueue(queue), 'utf8');
  writeFileSync(path.join(runDir, QUEUE_HTML_FILE), renderQueueHtml(queue), 'utf8');
  const rowsByType = countRows(queue.rows.map(({ type }) => type));
  updateRunRecord(runDir, (current) => ({
    ...current,
    queue: {
      output: QUEUE_FILE,
      markdown: QUEUE_MARKDOWN_FILE,
      html: QUEUE_HTML_FILE,
      sensitive,
      unreadReasons: Object.fromEntries(unreadReasons),
      recommendations: hasRecommendations ? RECOMMENDATIONS_FILE : null,
      counts: { rowsByType },
    },
  }));
  return {
    ok: true,
    output: QUEUE_FILE,
    markdown: QUEUE_MARKDOWN_FILE,
    html: QUEUE_HTML_FILE,
    counts: {
      rowsByType,
      recommendedRows: queue.rows.filter((row) => row.recommendation !== null).length,
    },
    rows: queue.rows.map(({ id, type }) => ({ id, type })),
    sensitiveFiles: listSensitiveFiles(queue.rows),
  };
}

/**
 * Writes one reading-guide agent's input per batch of the queue's sensitive files into `reading-guides/` and records
 * the batches, refusing a second run.
 */
export function runReadingGuideInput(runDir: string): CommandSuccess {
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.queue === undefined)
    throw new CommandError('missing-queue', 'the run record has no queue; run `queue` first');
  if (record.readingGuideInput !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a reading-guide input; use a new run directory');
  }
  const queue = readInput(path.join(runDir, record.queue.output), QueueFileSchema);
  const files = listGuidedFiles(queue.rows, excludedFiles(record));
  const batches = buildReadingGuideBatches(queue.rows, files, (file) =>
    countLines(readFileSync(path.join(exported.out, file), 'utf8')),
  ).map((input, index) => {
    const number = String(index + 1).padStart(2, '0');
    return {
      input,
      file: path.join(READING_GUIDES_DIR, `batch-${number}.json`),
      output: path.join(READING_GUIDES_DIR, `guide-${number}.json`),
    };
  });
  mkdirSync(path.join(runDir, READING_GUIDES_DIR), { recursive: true });
  for (const { input, file } of batches) {
    writeFileSync(path.join(runDir, file), `${JSON.stringify(input, null, 2)}\n`, 'utf8');
  }
  const recorded = batches.map(({ input, file, output }) => ({
    input: file,
    output,
    counts: { files: input.files.length },
  }));
  updateRunRecord(runDir, (current) => ({ ...current, readingGuideInput: { batches: recorded } }));
  return { ok: true, batches: recorded };
}

/**
 * Records the reviewer's dispositions and attestations of the queue in the run record and renders the stage 6 report
 * through the template, from the run's data and `report-notes.json`. It refuses with `undisposed-items` while any row
 * other than a sensitive-code row lacks a disposition, and with `missing-report-notes` before the notes exist. The
 * brief supplies the severity definitions, the directory against which a relative lens path resolves, and, beside it,
 * the library template of the template's variant. A second run replaces the dispositions and the report.
 */
export function runReport(
  runDir: string,
  options: { out: string | undefined; template: string; brief: string },
): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.queue === undefined)
    throw new CommandError('missing-queue', 'the run record has no queue; run `queue` first');
  const { coverage } = requireQueueInputs(record);
  const exported = requireExport(record);
  const notesFile = path.join(runDir, REPORT_NOTES_FILE);
  if (!existsSync(notesFile)) {
    throw new CommandError('missing-report-notes', `${notesFile} does not exist; the run writes it at stage 6`);
  }
  const notes = readInput(notesFile, ReportNotesSchema);
  const template = readReportTemplate(options.template);
  if (!existsSync(options.brief)) throw new CommandError('invalid-input', `the brief ${options.brief} does not exist`);
  const briefDir = path.dirname(options.brief);
  const severityDefinitions = readSeverityDefinitions(readFileSync(options.brief, 'utf8'), options.brief);
  const baseTemplate = readReportTemplate(path.join(briefDir, REPORT_TEMPLATES_DIR, `${template.variant}.md`));
  const queue = readInput(path.join(runDir, record.queue.output), QueueFileSchema);
  const { dispositions, attestations } = resolveDispositions(
    queue,
    readInput(path.join(runDir, DISPOSITIONS_FILE), DispositionsSchema),
  );
  const reports = readLensReports(runDir);
  const report = buildReport({
    queue,
    review: { dispositions, attestations },
    reports,
    coverage,
    exported,
    tools: record.baseline?.tools ?? [],
    lenses: readLenses(
      reports,
      briefDir,
      queue.rows.flatMap((row) => (row.type === 'finding' ? (row.item.carried?.lens ?? []) : [])),
    ),
    notes,
    template,
    baseTemplate,
  });
  const output = options.out ?? REPORT_FILE;
  writeFileSync(path.resolve(runDir, output), renderReport(report, template, severityDefinitions), 'utf8');
  updateRunRecord(runDir, (current) => ({
    ...current,
    report: { output, template: options.template, notes: REPORT_NOTES_FILE, dispositions, attestations },
  }));
  return { ok: true, output, ...report };
}

// region | Helpers

/**
 * Refuses an unread reason in a run that does not queue unread files, a reason for a directory that is not an unread
 * group, and, in a run that queues them, a group without a reason.
 */
function checkUnreadReasons(
  reasons: ReadonlyMap<string, string>,
  queuesUnread: boolean,
  groups: readonly string[],
): void {
  if (!queuesUnread && reasons.size > 0) {
    throw new CommandError('invalid-args', '--unread-reason applies to a rehearsal or a risk-based review only');
  }
  const unknown = reasons
    .keys()
    .filter((directory) => !groups.includes(directory))
    .toArray();
  if (unknown.length > 0) {
    throw new CommandError(
      'invalid-args',
      `--unread-reason names directories without unread files: ${unknown.join(', ')}`,
    );
  }
  const missing = queuesUnread ? groups.filter((directory) => !reasons.has(directory)) : [];
  if (missing.length > 0) {
    throw new CommandError('missing-unread-reasons', 'each group of unread files needs an --unread-reason', {
      directories: missing,
    });
  }
}

/** Counts a text's lines, a last line without a trailing newline included. */
function countLines(content: string): number {
  if (content === '') return 0;
  return content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
}

/** Counts the rows of each type, every type included. */
function countRows(types: readonly QueueRowType[]): Record<QueueRowType, number> {
  const counts: Record<QueueRowType, number> = {
    finding: 0,
    'earlier-finding': 0,
    'dismissed-lead': 0,
    'untraced-flow': 0,
    'sensitive-code': 0,
    coverage: 0,
  };
  for (const type of types) counts[type] += 1;
  return counts;
}

/** Returns the exported files that the run record's coverage excludes, such as links, lockfiles, and binaries. */
function excludedFiles(record: RunRecord): string[] {
  return (record.coverage?.excluded ?? []).map(({ file }) => file);
}

/** Normalizes each `--sensitive` path and refuses a duplicate and a path that covers no exported file. */
function parseSensitive(values: readonly string[], files: readonly string[]): string[] {
  const paths = values.map((value) => (value === '.' ? value : value.replace(/\/+$/, '')));
  for (const [index, sensitivePath] of paths.entries()) {
    if (sensitivePath === '') throw new CommandError('invalid-args', '--sensitive may not be empty');
    if (paths.indexOf(sensitivePath) !== index) {
      throw new CommandError('invalid-args', `--sensitive names ${sensitivePath} twice`);
    }
    if (files.every((file) => !isUnder(file, sensitivePath))) {
      throw new CommandError('invalid-args', `--sensitive ${sensitivePath} covers no exported file`);
    }
  }
  return paths;
}

/** Parses each `--unread-reason directory=text`, refusing an empty side and a second reason for one directory. */
function parseUnreadReasons(values: readonly string[]): Map<string, string> {
  const reasons = new Map<string, string>();
  for (const value of values) {
    const separator = value.indexOf('=');
    const directory = separator === -1 ? '' : value.slice(0, separator);
    const reason = separator === -1 ? '' : value.slice(separator + 1).trim();
    if (directory === '' || reason === '' || reasons.has(directory)) {
      throw new CommandError(
        'invalid-args',
        `--unread-reason expects directory=text, once per directory, got "${value}"`,
      );
    }
    reasons.set(directory, reason);
  }
  return reasons;
}

/**
 * Reads every challenger's output that the run record's challenge section names, refusing a batch whose output does
 * not exist, or returns undefined before the challenge step.
 */
function readChallenges(runDir: string, record: RunRecord): ChallengeItem[] | undefined {
  if (record.challengeInput === undefined) return undefined;
  return record.challengeInput.batches.flatMap(({ output }) => {
    const file = path.join(runDir, output);
    if (!existsSync(file)) {
      throw new CommandError('missing-challenge', `${file} does not exist; its challenger writes it`);
    }
    return readInput(file, ChallengeSchema).items;
  });
}

/**
 * Reads, in a retest, the earlier run's saved final findings and the IDs that the merge carried, or returns undefined
 * for a run that follows up no earlier run. A record from before `earlier-run` saved the findings is
 * `missing-earlier-findings`.
 */
function readEarlierFindings(runDir: string, record: RunRecord, merge: MergeRecord): QueueInputs['earlier'] {
  const { earlierRun } = record;
  if (earlierRun === undefined) return undefined;
  if (earlierRun.findingsFile === undefined) {
    throw new CommandError(
      'missing-earlier-findings',
      "the run record's earlierRun section lacks the saved findings; start a new run directory and run `earlier-run`",
    );
  }
  return {
    saved: readInput(path.join(runDir, earlierRun.findingsFile), EarlierFindingsFileSchema),
    carried: new Set((merge.decisions.carry ?? []).map(({ id }) => id)),
  };
}

/**
 * Reads every reading guide that the run record's reading-guide section names, refusing a batch whose output does not
 * exist, or returns undefined before the reading-guide step.
 */
function readReadingGuides(runDir: string, record: RunRecord): ReadingGuide['files'] | undefined {
  if (record.readingGuideInput === undefined) return undefined;
  return record.readingGuideInput.batches.flatMap(({ output }) => {
    const file = path.join(runDir, output);
    if (!existsSync(file)) {
      throw new CommandError('missing-reading-guide', `${file} does not exist; its reading-guide agent writes it`);
    }
    return readInput(file, ReadingGuideSchema).files;
  });
}

/** Returns the merge and coverage sections that the queue needs, throwing for each one that is missing. */
function requireQueueInputs(record: RunRecord): {
  merge: NonNullable<RunRecord['merge']>;
  coverage: NonNullable<RunRecord['coverage']>;
} {
  if (record.merge === undefined)
    throw new CommandError('missing-merge', 'the run record has no merge; run `merge` first');
  if (record.coverage === undefined) {
    throw new CommandError('missing-coverage', 'the run record has no coverage; run `coverage` first');
  }
  return { merge: record.merge, coverage: record.coverage };
}

// endregion | Helpers

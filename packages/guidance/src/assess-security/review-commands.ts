/** The stage 5 and 6 commands: the review queue from the run's state, and the report from the disposed queue. */
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { readResults } from './dispose.ts';
import type { ParsedFlags } from './flags.ts';
import { RecommendationsSchema, RefutationSchema } from './input-schemas.ts';
import { readLensReports } from './lens-reports.ts';
import { buildQueue, isUnder, renderQueue } from './queue.ts';
import { readInput } from './read-input.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import { MergedFileSchema, type QueueRowType, type RunRecord } from './schemas.ts';

/** A command's success payload. */
export type CommandSuccess = { ok: true } & Record<string, unknown>;

/** The file, inside the run directory, in which the refuter writes its verdicts. */
export const REFUTATION_FILE = 'refutation.json';

/** The file, inside the run directory, in which the run writes its recommended dispositions. */
export const RECOMMENDATIONS_FILE = 'recommendations.json';

/** The files, inside the run directory, into which `queue` writes the queue. */
export const QUEUE_FILE = 'queue.json';
export const QUEUE_MARKDOWN_FILE = 'queue.md';

/** Builds the review queue from the run's state and writes `queue.json` and `queue.md`. */
export function runQueue(runDir: string, flags: ParsedFlags): CommandSuccess {
  const record = readRunRecord(runDir);
  const exported = requireExport(record);
  if (record.report !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a report, which disposed of this queue');
  }
  const { merge, coverage } = requireQueueInputs(record);
  const purpose = record.purpose ?? 'review';
  if (purpose === 'review' && !coverage.complete) {
    throw new CommandError('incomplete-coverage', 'a review needs complete coverage before its queue; see `coverage`');
  }
  const sensitive = parseSensitive(flags.get('sensitive') ?? [], exported.files);
  const unreadReasons = parseUnreadReasons(flags.get('unread-reason') ?? []);
  checkUnreadReasons(
    unreadReasons,
    purpose,
    coverage.groups.map(({ directory }) => directory),
  );

  const refutationFile = path.join(runDir, REFUTATION_FILE);
  if (!existsSync(refutationFile)) {
    throw new CommandError('missing-refutation', `${refutationFile} does not exist; the refuter writes it`);
  }
  const recommendationsFile = path.join(runDir, RECOMMENDATIONS_FILE);
  const hasRecommendations = existsSync(recommendationsFile);
  const queue = buildQueue({
    merged: readInput(path.join(runDir, merge.output), MergedFileSchema),
    refutation: readInput(refutationFile, RefutationSchema),
    results: (record.baseline?.tools ?? []).flatMap((tool) =>
      tool.output === null ? [] : readResults(path.join(runDir, tool.output)).results,
    ),
    coverage,
    exported,
    purpose,
    reports: readLensReports(runDir),
    sensitive,
    unreadReasons,
    recommendations: hasRecommendations ? readInput(recommendationsFile, RecommendationsSchema) : undefined,
  });

  writeFileSync(path.join(runDir, QUEUE_FILE), `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
  writeFileSync(path.join(runDir, QUEUE_MARKDOWN_FILE), renderQueue(queue), 'utf8');
  const counts = countRows(queue.rows.map(({ type }) => type));
  updateRunRecord(runDir, (current) => ({
    ...current,
    queue: {
      output: QUEUE_FILE,
      markdown: QUEUE_MARKDOWN_FILE,
      sensitive,
      unreadReasons: Object.fromEntries(unreadReasons),
      recommendations: hasRecommendations ? RECOMMENDATIONS_FILE : null,
      counts,
    },
  }));
  return {
    ok: true,
    output: QUEUE_FILE,
    markdown: QUEUE_MARKDOWN_FILE,
    counts,
    rows: queue.rows.map(({ id, type }) => ({ id, type })),
    recommended: queue.rows.filter((row) => row.recommendation !== null).length,
  };
}

// region | Helpers

/**
 * Refuses an unread reason in a review, a reason for a directory that is not an unread group, and, in a rehearsal, a
 * group without a reason.
 */
function checkUnreadReasons(reasons: ReadonlyMap<string, string>, purpose: string, groups: readonly string[]): void {
  if (purpose === 'review' && reasons.size > 0) {
    throw new CommandError('invalid-args', '--unread-reason applies to a rehearsal only');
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
  const missing = purpose === 'rehearsal' ? groups.filter((directory) => !reasons.has(directory)) : [];
  if (missing.length > 0) {
    throw new CommandError('missing-unread-reasons', 'each group of unread files needs an --unread-reason', {
      directories: missing,
    });
  }
}

/** Counts the rows of each type, every type included. */
function countRows(types: readonly QueueRowType[]): Record<QueueRowType, number> {
  const counts: Record<QueueRowType, number> = {
    finding: 0,
    'dismissed-lead': 0,
    'untraced-flow': 0,
    'sensitive-code': 0,
    coverage: 0,
  };
  for (const type of types) counts[type] += 1;
  return counts;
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

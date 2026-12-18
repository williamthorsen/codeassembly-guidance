/** The stage 3 and 4 commands, which turn the lens reports into coverage, merged findings, and the refuter's input. */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { computeCoverage } from './coverage.ts';
import { disposeLead } from './dispose.ts';
import { type ParsedFlags, parseReadingDepth, readRequired } from './flags.ts';
import { readLensReports } from './lens-reports.ts';
import { mergeFindings, planDismissals } from './merge.ts';
import { readInput } from './read-input.ts';
import { buildRefuterInput } from './refuter-input.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import { MergedFileSchema } from './schemas.ts';

/** A command's success payload. */
export type CommandSuccess = { ok: true } & Record<string, unknown>;

/** The file, inside the run directory, into which `merge` writes the merged findings. */
export const MERGED_FILE = 'merged.json';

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
 * Merges the lens reports' findings into `merged.json`, and marks the leads that the reports dismiss. It first
 * replaces the run record's coverage section, and refuses with `incomplete-coverage` a review whose coverage is
 * incomplete unless the record has a risk-based reading depth.
 */
export function runMerge(runDir: string, flags: ParsedFlags): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.merge !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a merge; use a new run directory');
  }
  const decisions = { join: parseGroups(flags.get('join')), keepApart: parseGroups(flags.get('keep-apart')) };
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
  const merged = mergeFindings(reports, decisions);
  const dismissals = planDismissals(runDir, record, reports);
  for (const { id, reason } of dismissals.dismiss) disposeLead(runDir, record, id, reason);
  writeFileSync(path.join(runDir, MERGED_FILE), `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  const counts = { items: merged.items.length, untracedFlows: merged.untraced.length };
  updateRunRecord(runDir, (current) => ({ ...current, merge: { output: MERGED_FILE, counts, decisions } }));
  return {
    ok: true,
    output: MERGED_FILE,
    counts,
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

/** Writes the refuter's input from `merged.json` and prints it. */
export function runRefuterInput(runDir: string): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.merge === undefined)
    throw new CommandError('missing-merge', 'the run record has no merge; run `merge` first');
  if (record.refuterInput !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a refuter input; use a new run directory');
  }
  const items = buildRefuterInput(readInput(path.join(runDir, record.merge.output), MergedFileSchema));
  writeFileSync(path.join(runDir, REFUTER_INPUT_FILE), `${JSON.stringify(items, null, 2)}\n`, 'utf8');
  updateRunRecord(runDir, (current) => ({ ...current, refuterInput: { output: REFUTER_INPUT_FILE } }));
  return { ok: true, output: REFUTER_INPUT_FILE, items };
}

// region | Helpers

/** Parses each value of a group flag as comma-separated references. */
function parseGroups(values: readonly string[] | undefined): string[][] {
  return (values ?? []).map((value) =>
    value
      .split(',')
      .map((reference) => reference.trim())
      .filter((reference) => reference !== ''),
  );
}

// endregion | Helpers

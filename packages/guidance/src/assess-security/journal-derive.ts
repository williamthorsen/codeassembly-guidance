/**
 * The entries that each run-writing command adds to the journal, derived from the run's state before and after the
 * command. An entry holds IDs, rules, classes, locations, counts, and enums, and never a scanner's message, an agent's
 * text, or a reason.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import type { DeriveEntries, EntryDraft, EntryDraftOf } from '@williamthorsen/readout-journal';

import { readResults } from './dispose.ts';
import { LensReportSchema } from './input-schemas.ts';
import { findOpenStage } from './journal.ts';
import type { JournalEvents } from './journal-schemas.ts';
import { LENS_REPORTS_DIR } from './lens-reports.ts';
import { readInput } from './read-input.ts';
import { readRunRecord } from './run-record.ts';
import {
  MergedFileSchema,
  type QueueFile,
  QueueFileSchema,
  type QueueRow,
  type RunRecord,
  type ScanResult,
  STAGE_NUMBERS,
  type StageNumber,
  type ToolRecord,
} from './schemas.ts';

/** The state of a run from which the journal's entries are derived. */
export interface RunSnapshot {
  record: RunRecord;
  queue: QueueFile | undefined;
}

/** The command that changed the run, with its flags and its run directory, from which the derivations read files. */
export interface CommandAction {
  command: string;
  flags: ReadonlyMap<string, readonly string[]>;
  runDir: string;
}

export type CommandDerivation = DeriveEntries<RunSnapshot, CommandAction, JournalEvents>;

type Draft = EntryDraft<JournalEvents>;

/** The derivation of each command that changes the run. */
export const JOURNALED_COMMANDS: Readonly<Record<string, CommandDerivation>> = {
  baseline: deriveScans,
  'challenge-input': (_before, _action, after) => {
    const batches = after.record.challengeInput?.batches ?? [];
    const rows = batches.reduce((total, batch) => total + batch.rows, 0);
    return [
      buildDraft('challenges-batched', [], { stage: findStage(after), counts: { batches: batches.length, rows } }),
    ];
  },
  clock: (_before, action) => {
    const stage = STAGE_NUMBERS.find((value) => value === action.flags.get('stage')?.[0]);
    if (stage === undefined) return [];
    const type = action.flags.get('event')?.[0] === 'end' ? 'stage-ended' : 'stage-started';
    return [buildDraft(type, [], { stage })];
  },
  coverage: deriveCoverage,
  'dispose-lead': deriveDismissal,
  export: (_before, _action, after) => {
    const exportRecord = after.record.export;
    if (exportRecord === undefined) return [];
    return [
      buildDraft('tree-exported', [], {
        stage: findStage(after),
        commit: exportRecord.commit,
        purpose: after.record.purpose ?? 'review',
        counts: { files: exportRecord.files.length },
        scopePaths: exportRecord.scope,
        excludedPaths: exportRecord.exclude,
      }),
    ];
  },
  merge: (before, action, after) => [...deriveCoverage(before, action, after), ...deriveMerge(action, after)],
  'pii-scan': deriveScans,
  queue: deriveQueue,
  'reading-depth': (_before, _action, after) => {
    const depth = after.record.readingDepth?.depth;
    if (depth === undefined) return [];
    return [buildDraft('reading-depth-set', [], { stage: findStage(after), depth, reasonFile: 'run.json' })];
  },
  'reading-guide-input': (_before, _action, after) => {
    const batches = after.record.readingGuideInput?.batches ?? [];
    const files = batches.reduce((total, batch) => total + batch.files, 0);
    return [
      buildDraft('reading-guides-batched', [], { stage: findStage(after), counts: { batches: batches.length, files } }),
    ];
  },
  'refuter-input': (_before, _action, after) => [
    buildDraft('refuter-input-written', [], {
      stage: findStage(after),
      counts: { items: after.record.merge?.items ?? 0 },
    }),
  ],
  report: deriveReport,
};

/** Reads the state of the run from which the journal's entries are derived. */
export function takeSnapshot(runDir: string): RunSnapshot {
  const queueFile = path.join(runDir, 'queue.json');
  return {
    record: readRunRecord(runDir),
    queue: existsSync(queueFile) ? readInput(queueFile, QueueFileSchema) : undefined,
  };
}

// region | Helpers

/** Builds a draft of one event type. */
function buildDraft<K extends keyof JournalEvents>(
  type: K,
  subjects: readonly string[],
  data: JournalEvents[K],
): EntryDraftOf<JournalEvents, K> {
  return { type, subjects, data };
}

/** Derives the coverage that `coverage` or `merge` computed, and each lens report that no earlier coverage counted. */
function deriveCoverage(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const coverage = after.record.coverage;
  if (coverage === undefined) return [];
  const stage = findStage(after);
  const drafts: Draft[] = [
    buildDraft('coverage-computed', [], {
      stage,
      counts: { reports: coverage.reports.length, readableFiles: coverage.readable, filesRead: coverage.read },
      complete: coverage.complete,
    }),
  ];
  const countedReports = new Set(before.record.coverage?.reports);
  const receivedReports = coverage.reports.filter((report) => !countedReports.has(report));
  for (const name of receivedReports) {
    const file = path.join(action.runDir, LENS_REPORTS_DIR, `${name}.json`);
    const report = readInput(file, LensReportSchema);
    drafts.push(
      buildDraft('lens-report-received', [name], {
        stage,
        label: report.lens.label,
        counts: { filesRead: report.filesRead.length, findings: report.findings.length },
        writtenAt: statSync(file).mtime.toISOString(),
      }),
    );
    for (const finding of report.findings) {
      drafts.push(
        buildDraft('lens-finding', [`${name}/${finding.id}`, locate(finding.file, finding.startLine)], {
          stage,
          reportName: name,
          findingId: finding.id,
          label: report.lens.label,
          entry: finding.entry,
          likelihood: finding.likelihood,
          impact: finding.impact,
          confidence: finding.confidence,
          file: finding.file,
          startLine: finding.startLine,
          endLine: finding.endLine,
        }),
      );
    }
  }
  return drafts;
}

/** Derives the lead that `dispose-lead` dismissed. */
function deriveDismissal(_before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const id = action.flags.get('id')?.[0];
  const tools = after.record.baseline?.tools ?? [];
  for (const tool of tools) {
    if (tool.output === null) continue;
    const result = readResults(path.join(action.runDir, tool.output)).results.find((entry) => entry.id === id);
    if (result === undefined) continue;
    return [
      buildDraft('lead-dismissed', [result.id, ...listLocations(result)], {
        stage: findStage(after),
        tool: result.tool,
        rule: result.rule,
        file: result.file,
        startLine: result.startLine,
        reasonFile: tool.output,
      }),
    ];
  }
  return [];
}

/** Derives the merge decisions and the merged items that `merge` wrote. */
function deriveMerge(action: CommandAction, after: RunSnapshot): Draft[] {
  const merge = after.record.merge;
  if (merge === undefined) return [];
  const stage = findStage(after);
  const mergedFile = readInput(path.join(action.runDir, merge.output), MergedFileSchema);
  return [
    ...merge.decisions.join.map((group) => buildDraft('overlap-joined', group, { stage })),
    ...merge.decisions.keepApart.map((group) => buildDraft('overlap-kept-apart', group, { stage })),
    ...mergedFile.items.map((item) =>
      buildDraft('item-merged', [item.id, locate(item.file, item.startLine)], {
        stage,
        label: item.label,
        sources: item.sources,
        severities: item.severities.map(({ severity }) => severity),
        confidence: item.confidence,
        file: item.file,
        startLine: item.startLine,
        endLine: item.endLine,
      }),
    ),
  ];
}

/**
 * Derives what `queue` added since the queue that it replaced: the refutations on the first build, each guide,
 * recommendation, and challenge that the earlier queue lacked, and the queue's size.
 */
function deriveQueue(before: RunSnapshot, _action: CommandAction, after: RunSnapshot): Draft[] {
  const queue = after.queue;
  if (queue === undefined) return [];
  const stage = findStage(after);
  const earlierRowsById = new Map((before.queue?.rows ?? []).map((row) => [row.id, row]));
  const drafts: Draft[] = [];
  for (const row of queue.rows) {
    const previousRow = earlierRowsById.get(row.id);
    if (row.type === 'finding' && before.queue === undefined) {
      drafts.push(
        buildDraft('refutation-received', [row.id], {
          stage,
          verdict: row.refutation.verdict,
          severity: row.refutation.severity.severity,
        }),
      );
    }
    if (row.type === 'sensitive-code') {
      const guidedFiles = new Set(listGuidedFiles(previousRow));
      const receivedFiles = listGuidedFiles(row).filter((entry) => !guidedFiles.has(entry));
      drafts.push(...receivedFiles.map((file) => buildDraft('reading-guide-received', [file], { stage })));
    }
    if (row.recommendation !== null && (previousRow === undefined || previousRow.recommendation === null)) {
      drafts.push(
        buildDraft('recommendation-recorded', [row.id], {
          stage,
          rowType: row.type,
          disposition: row.recommendation.disposition,
          reasonFile: 'recommendations.json',
        }),
      );
    }
    const challenge = row.type === 'finding' ? row.challenge : undefined;
    const challenged =
      previousRow?.type === 'finding' && previousRow.challenge !== null && previousRow.challenge !== undefined;
    if (challenge !== null && challenge !== undefined && !challenged) {
      drafts.push(
        buildDraft('challenge-received', [row.id], {
          stage,
          verdict: challenge.verdict,
          disposition: challenge.disposition ?? null,
        }),
      );
    }
  }
  const recommendedRows = queue.rows.filter((row) => row.recommendation !== null).length;
  drafts.push(buildDraft('queue-built', [], { stage, counts: { rows: queue.rows.length, recommendedRows } }));
  return drafts;
}

/** Derives each disposition that `report` recorded, and the report. */
function deriveReport(_before: RunSnapshot, _action: CommandAction, after: RunSnapshot): Draft[] {
  const report = after.record.report;
  if (report === undefined) return [];
  const stage = findStage(after);
  return [
    ...report.dispositions.map((disposition) =>
      buildDraft('disposition-recorded', [disposition.row], {
        stage,
        rowType: disposition.type,
        disposition: disposition.disposition,
        severity: disposition.severity?.severity ?? null,
        wasRecommendationAccepted: disposition.acceptedRecommendation,
        reasonFile: 'dispositions.json',
      }),
    ),
    buildDraft('report-rendered', [], {
      stage,
      outputFile: report.output,
      counts: { dispositions: report.dispositions.length },
    }),
  ];
}

/** Derives each tool that `baseline` or `pii-scan` added to the run record, and each result that it saved. */
function deriveScans(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const stage = findStage(after);
  const tools = (after.record.baseline?.tools ?? []).slice(before.record.baseline?.tools.length ?? 0);
  return tools.flatMap((tool) => {
    const results = tool.output === null ? [] : readResults(path.join(action.runDir, tool.output)).results;
    return [draftScanner(tool, stage), ...results.map((result) => draftResult(result, stage))];
  });
}

/** Builds the entry of one saved result, by its location only. */
function draftResult(result: ScanResult, stage: StageNumber | null): Draft {
  const subjects = [result.id, ...listLocations(result)];
  if (result.tool === 'personal-data') {
    return buildDraft('personal-data-result', subjects, {
      stage,
      class: result.rule,
      file: result.file,
      startLine: result.startLine,
    });
  }
  const place = result.detail === 'tree' ? 'tree' : result.detail?.startsWith('history') === true ? 'history' : null;
  return buildDraft('scan-result', subjects, {
    stage,
    tool: result.tool,
    rule: result.rule,
    file: result.file,
    startLine: result.startLine,
    place,
    commit: place === 'history' ? result.commit : null,
    disposition: result.disposition,
  });
}

/** Builds the entry of one scanner by its status. */
function draftScanner(tool: ToolRecord, stage: StageNumber | null): Draft {
  const data = { stage, name: tool.name, version: tool.version, counts: { results: tool.results } };
  if (tool.status === 'ran') return buildDraft('scanner-ran', [tool.name], data);
  return buildDraft(tool.status === 'failed' ? 'scanner-failed' : 'scanner-not-run', [tool.name], data);
}

/** Returns the stage that is open after the command. */
function findStage(snapshot: RunSnapshot): StageNumber | null {
  return findOpenStage(snapshot.record);
}

/** Returns the files of a sensitive-code row that have a reading guide. */
function listGuidedFiles(row: QueueRow | undefined): string[] {
  if (row?.type !== 'sensitive-code') return [];
  return (row.byFile ?? []).filter(({ guide }) => guide !== null && guide !== undefined).map(({ file }) => file);
}

/** Returns a saved result's location as a subject, or none when the result does not name a file. */
function listLocations(result: ScanResult): string[] {
  return result.file === null ? [] : [locate(result.file, result.startLine)];
}

/** Returns a location as `file:line`, or the file alone without a line. */
function locate(file: string, line: number | null): string {
  return line === null ? file : `${file}:${line}`;
}

// endregion | Helpers

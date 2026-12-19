/**
 * The entries that each run-writing command adds to the journal, derived from the run's state before and after the
 * command. An entry holds IDs, rules, classes, locations, counts, and enums, and never a scanner's message, an agent's
 * text, or a reason.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { LensReportSchema } from './input-schemas.ts';
import {
  buildDraft,
  type CommandAction,
  type CommandDerivation,
  type Draft,
  findStage,
  locate,
  type RunSnapshot,
} from './journal-drafts.ts';
import { deriveDismissals, deriveScans, listDismissedResults } from './journal-scan-derivations.ts';
import { LENS_REPORTS_DIR } from './lens-reports.ts';
import { MATCH_FILE, MATCH_INPUT_FILE } from './match.ts';
import { readInput } from './read-input.ts';
import { readRunRecords, RECORDS_FILE } from './records-file.ts';
import type { StoredRecord } from './records-schemas.ts';
import { readRunRecord } from './run-record.ts';
import { MergedFileSchema, QueueFileSchema, type QueueRow, STAGE_NUMBERS } from './schemas.ts';

/** The derivation of each command that changes the run. */
export const JOURNALED_COMMANDS: Readonly<Record<string, CommandDerivation>> = {
  baseline: deriveScans,
  'challenge-input': (_before, _action, after) => {
    const batches = after.record.challengeInput?.batches ?? [];
    const rowCount = batches.reduce((total, batch) => total + batch.counts.rows, 0);
    const counts = { batches: batches.length, rows: rowCount };
    return [buildDraft('challenges-batched', [], { stage: findStage(after), counts })];
  },
  clock: (_before, action) => {
    const stage = STAGE_NUMBERS.find((value) => value === action.flags.get('stage')?.[0]);
    if (stage === undefined) return [];
    const type = action.flags.get('event')?.[0] === 'end' ? 'stage-ended' : 'stage-started';
    return [buildDraft(type, [], { stage })];
  },
  coverage: deriveCoverage,
  'dispose-lead': deriveDismissals,
  'earlier-run': (_before, _action, after) => {
    const earlierRun = after.record.earlierRun;
    if (earlierRun === undefined) return [];
    const counts = { findings: earlierRun.findings.length };
    return [
      buildDraft('earlier-run-recorded', [], { stage: findStage(after), counts, lastNumber: earlierRun.lastNumber }),
    ];
  },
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
        revealFlagged: after.record.revealFlagged === true,
      }),
    ];
  },
  match: (before, action, after) => {
    const stage = findStage(after);
    const data = { stage, reasonFile: MATCH_FILE };
    return readRunRecords(action.runDir)
      .slice(before.recordCount)
      .flatMap((record): Draft[] => {
        if (record.type === 'observation' && record.carriedFrom !== null) {
          return [buildDraft('finding-carried', [record.carriedFrom, `M${record.observation.slice(1)}`], data)];
        }
        if (record.type !== 'match') return [];
        if (record.kind === 'outside-export') return [buildDraft('finding-outside-export', [record.finding], data)];
        return [buildDraft('finding-linked', [record.finding, `M${(record.observation ?? '').slice(1)}`], data)];
      });
  },
  'match-input': (_before, action, after) => {
    const input = readInput(path.join(action.runDir, MATCH_INPUT_FILE), MatchInputCountsSchema);
    const counts = { items: input.items.length, findings: input.findings.length };
    return [buildDraft('match-input-written', [], { stage: findStage(after), counts })];
  },
  merge: (before, action, after) => [
    ...deriveCoverage(before, action, after),
    ...deriveDismissals(before, action, after),
    ...deriveMerge(action, after),
  ],
  'pii-scan': deriveScans,
  queue: deriveQueue,
  'reading-depth': (_before, _action, after) => {
    const depth = after.record.readingDepth?.depth;
    if (depth === undefined) return [];
    return [buildDraft('reading-depth-set', [], { stage: findStage(after), depth, reasonFile: 'run.json' })];
  },
  'reading-guide-input': (_before, _action, after) => {
    const batches = after.record.readingGuideInput?.batches ?? [];
    const fileCount = batches.reduce((total, batch) => total + batch.counts.files, 0);
    const counts = { batches: batches.length, files: fileCount };
    return [buildDraft('reading-guides-batched', [], { stage: findStage(after), counts })];
  },
  record: (_before, action, after) => {
    const record = readRunRecords(action.runDir).at(-1);
    if (record === undefined || !isAppendedByRecord(record)) return [];
    return [draftRecordAppended(record, after)];
  },
  rule: (before, action, after) =>
    readRunRecords(action.runDir)
      .slice(before.recordCount)
      .flatMap((record) => (isAppendedByRecord(record) ? [draftRecordAppended(record, after)] : [])),
  'refuter-input': (_before, _action, after) => [
    buildDraft('refuter-input-written', [], {
      stage: findStage(after),
      counts: { items: after.record.merge?.counts.items ?? 0 },
    }),
  ],
  report: deriveReport,
  seal: (_before, action, after) => {
    const seal = readRunRecords(action.runDir).at(-1);
    if (seal?.type !== 'seal') return [];
    const minted = seal.minted.map(({ finding }) => finding);
    return [
      buildDraft('run-sealed', [seal.id, ...minted], { stage: findStage(after), counts: { minted: minted.length } }),
    ];
  },
  'trace-input': (_before, _action, after) => {
    const traceInput = after.record.traceInput;
    if (traceInput === undefined) return [];
    const flowCount = traceInput.groups.reduce((total, group) => total + group.flows.length, 0);
    const counts = { groups: traceInput.groups.length, flows: flowCount, ungroupedFlows: traceInput.ungrouped.length };
    return [buildDraft('traces-batched', [], { stage: findStage(after), counts })];
  },
};

/** Reads the state of the run from which the journal's entries are derived. */
export function takeSnapshot(runDir: string): RunSnapshot {
  const queueFile = path.join(runDir, 'queue.json');
  const record = readRunRecord(runDir);
  return {
    record,
    queue: existsSync(queueFile) ? readInput(queueFile, QueueFileSchema) : undefined,
    dismissedResults: listDismissedResults(runDir, record),
    recordCount: countRecordLines(runDir),
  };
}

// region | Helpers

/** A record that `record` or `rule` appends. */
type RecordAppended = Exclude<StoredRecord, { type: 'match' | 'seal' }>;

/** The parts of `match-input.json` that its journal entry counts. */
const MatchInputCountsSchema = z.looseObject({ items: z.array(z.unknown()), findings: z.array(z.unknown()) });

/** Counts the lines of the run's `records.jsonl` without parsing them, so that a corrupt line fails only its reader. */
function countRecordLines(runDir: string): number {
  const file = path.join(runDir, RECORDS_FILE);
  if (!existsSync(file)) return 0;
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '').length;
}

/** Derives the coverage that `coverage` or `merge` computed, and each lens report that no earlier coverage counted. */
function deriveCoverage(before: RunSnapshot, action: CommandAction, after: RunSnapshot): Draft[] {
  const coverage = after.record.coverage;
  if (coverage === undefined) return [];
  const stage = findStage(after);
  const drafts: Draft[] = [
    buildDraft('coverage-computed', [], {
      stage,
      counts: { reports: coverage.reports.length, ...coverage.counts },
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
          standardEntry: finding.entry,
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
  const recommendedRowCount = queue.rows.filter((row) => row.recommendation !== null).length;
  const counts = { rows: queue.rows.length, recommendedRows: recommendedRowCount };
  drafts.push(buildDraft('queue-built', [], { stage, counts }));
  return drafts;
}

/** Derives each disposition and attestation that `report` recorded, and the report. */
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
    ...(report.attestations ?? []).map((attestation) =>
      buildDraft('attestation-recorded', [attestation.row], {
        stage,
        counts: { files: attestation.files.length, filesRead: attestation.filesRead.length },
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

/** Drafts the entry of one appended record: its ID and the observation or finding that it concerns. */
function draftRecordAppended(record: RecordAppended, after: RunSnapshot): Draft {
  const subject = findRecordSubject(record);
  return buildDraft('record-appended', subject === undefined ? [record.id] : [record.id, subject], {
    stage: findStage(after),
    recordType: record.type,
    authorKind: record.by.kind,
    reasonFile: RECORDS_FILE,
  });
}

/** Returns the observation or finding that a record concerns, or undefined for a run record. */
function findRecordSubject(record: RecordAppended): string | undefined {
  if (record.type === 'run') return undefined;
  return record.type === 'follow-up' ? record.finding : record.observation;
}

/** Returns whether `record` or `rule` appended the record, rather than the helper's `match` or `seal`. */
function isAppendedByRecord(record: StoredRecord): record is RecordAppended {
  return record.type !== 'match' && record.type !== 'seal';
}

/** Returns the files of a sensitive-code row that have a reading guide. */
function listGuidedFiles(row: QueueRow | undefined): string[] {
  if (row?.type !== 'sensitive-code') return [];
  return (row.byFile ?? []).filter(({ guide }) => guide !== null && guide !== undefined).map(({ file }) => file);
}

// endregion | Helpers

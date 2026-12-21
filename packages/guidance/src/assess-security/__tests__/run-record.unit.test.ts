import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, RUN_RECORD_FILE, updateRunRecord } from '../run-record.ts';
import { BRIEF_VERSION } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';

const START = new Date('2026-12-16T12:00:00.000Z');
const END = new Date('2026-12-16T12:05:30.000Z');
const BATCH_FILES = { input: 'batches/batch-01.json', output: 'batches/output-01.json' };
const COVERAGE = { reports: ['lenses/injection-01.json'], complete: true, groups: [], excluded: [] };
const MERGE = { output: 'merged.json', decisions: { join: [], keepApart: [] } };
const QUEUE = {
  output: 'queue.json',
  markdown: 'queue.md',
  sensitive: [],
  unreadReasons: {},
  recommendations: null,
};
const ROWS_BY_TYPE = { finding: 9, 'dismissed-lead': 1, 'untraced-flow': 7, 'sensitive-code': 0, coverage: 0 };

describe('clock', () => {
  it('writes the start and the end of a stage from the clock, creating the run directory', () => {
    const runDir = path.join(makeScratchDir('security-clock-'), 'run');

    const started = runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'start'], atTime(START));
    const ended = runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'end'], atTime(END));

    expect(started).toEqual({ ok: true, stage: '1', event: 'start', time: START.toISOString() });
    expect(ended).toMatchObject({ ok: true, time: END.toISOString() });
    expect(readRunRecord(runDir)).toEqual({
      briefVersion: BRIEF_VERSION,
      stages: { 1: { start: START.toISOString(), end: END.toISOString() } },
    });
  });

  it.each([
    ['a second start', ['start', 'start']],
    ['an end without a start', ['end']],
    ['a second end', ['start', 'end', 'end']],
  ])('refuses %s and keeps the recorded times', (_label, events) => {
    const runDir = makeScratchDir('security-clock-');
    const results = events.map((event) =>
      runCli(['clock', '--run-dir', runDir, '--stage', '3', '--event', event], atTime(START)),
    );

    expect(results.at(-1)).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(results.slice(0, -1).every((result) => result.ok)).toBe(true);
  });

  it('keeps sections of the run record that it does not describe', () => {
    const runDir = makeScratchDir('security-clock-');
    writeFileSync(
      path.join(runDir, RUN_RECORD_FILE),
      JSON.stringify({ briefVersion: 2, stages: {}, coverage: { unread: 3 } }),
    );

    runCli(['clock', '--run-dir', runDir, '--stage', '0', '--event', 'start'], atTime(START));

    expect(JSON.parse(readFileSync(path.join(runDir, RUN_RECORD_FILE), 'utf8'))).toMatchObject({
      coverage: { unread: 3 },
    });
  });

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 19, 20, 21])(
    'resumes a run begun under brief version %i and keeps its version',
    (briefVersion) => {
      const runDir = makeScratchDir('security-clock-');
      writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify({ briefVersion, stages: {} }));

      const started = runCli(['clock', '--run-dir', runDir, '--stage', '1', '--event', 'start'], atTime(START));

      expect(started).toMatchObject({ ok: true });
      expect(JSON.parse(readFileSync(path.join(runDir, RUN_RECORD_FILE), 'utf8'))).toMatchObject({ briefVersion });
    },
  );

  it('reports invalid-run-record for a record that is not JSON or names another brief version', () => {
    const runDir = makeScratchDir('security-clock-');
    const argv = ['clock', '--run-dir', runDir, '--stage', '0', '--event', 'start'];

    writeFileSync(path.join(runDir, RUN_RECORD_FILE), '{');
    expect(runCli(argv, atTime(START))).toMatchObject({ ok: false, error: 'invalid-run-record' });

    writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify({ briefVersion: 1, stages: {} }));
    expect(runCli(argv, atTime(START))).toMatchObject({ ok: false, error: 'invalid-run-record' });
  });
});

describe('readRunRecord', () => {
  it('reads a record written before its counts moved into `counts` objects in the current shape', () => {
    const runDir = makeScratchDir('security-record-');
    writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify(buildRecordBeforeCounts()));

    expect(readRunRecord(runDir)).toEqual(buildRecordWithCounts());
  });

  it('reads a record in the current shape unchanged', () => {
    const runDir = makeScratchDir('security-record-');
    writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify(buildRecordWithCounts()));

    expect(readRunRecord(runDir)).toEqual(buildRecordWithCounts());
  });

  it('saves a record written before its counts moved in the current shape on the next write', () => {
    const runDir = makeScratchDir('security-record-');
    const file = path.join(runDir, RUN_RECORD_FILE);
    writeFileSync(file, JSON.stringify(buildRecordBeforeCounts()));

    updateRunRecord(runDir, (record) => record);

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(buildRecordWithCounts());
  });

  it('reads a report section that consolidates a finding into others', () => {
    const runDir = makeScratchDir('security-record-');
    const consolidated = {
      row: 'M02',
      type: 'finding',
      disposition: 'consolidated',
      severity: null,
      into: ['M01', 'M03'],
      reason: 'The same flaw as M01 and M03.',
      reviewer: 'Ada',
      acceptedRecommendation: null,
    };
    const record = { ...buildRecordWithCounts(), report: { output: 'report.md', dispositions: [consolidated] } };
    writeFileSync(path.join(runDir, RUN_RECORD_FILE), JSON.stringify(record));

    expect(readRunRecord(runDir).report?.dispositions).toEqual([consolidated]);
  });

  it('reports invalid-run-record for a section that has both a bare count and `counts`', () => {
    const runDir = makeScratchDir('security-record-');
    const record = buildRecordWithCounts();
    writeFileSync(
      path.join(runDir, RUN_RECORD_FILE),
      JSON.stringify({ ...record, merge: { ...record.merge, items: 9 } }),
    );

    const result = runCli(['clock', '--run-dir', runDir, '--stage', '6', '--event', 'start'], atTime(START));

    expect(result).toMatchObject({ ok: false, error: 'invalid-run-record' });
  });
});

// region | Helpers

/** Builds a context whose clock always reads `time`. */
function atTime(time: Date) {
  return buildContext('/nowhere', { now: () => time });
}

/** Builds a finished run's sections as a helper wrote them before counts moved into `counts` objects. */
function buildRecordBeforeCounts() {
  return {
    briefVersion: 7,
    stages: { 5: { start: START.toISOString(), end: END.toISOString() } },
    baseline: { tools: [buildTool({ results: 6 })] },
    coverage: { ...COVERAGE, readable: 35, read: 35 },
    merge: { ...MERGE, items: 9, untraced: 7 },
    readingGuideInput: { batches: [{ ...BATCH_FILES, files: 4 }] },
    challengeInput: { batches: [{ ...BATCH_FILES, rows: 9 }] },
    queue: { ...QUEUE, counts: ROWS_BY_TYPE },
  };
}

/** Builds the sections of `buildRecordBeforeCounts` with each count in its section's `counts`. */
function buildRecordWithCounts() {
  return {
    briefVersion: 7,
    stages: { 5: { start: START.toISOString(), end: END.toISOString() } },
    baseline: { tools: [buildTool({ counts: { results: 6 } })] },
    coverage: { ...COVERAGE, counts: { readableFiles: 35, filesRead: 35 } },
    merge: { ...MERGE, counts: { items: 9, untracedFlows: 7 } },
    readingGuideInput: { batches: [{ ...BATCH_FILES, counts: { files: 4 } }] },
    challengeInput: { batches: [{ ...BATCH_FILES, counts: { rows: 9 } }] },
    queue: { ...QUEUE, counts: { rowsByType: ROWS_BY_TYPE } },
  };
}

/** Builds a gitleaks tool record with `count`, its count field in one shape or the other. */
function buildTool(count: Record<string, unknown>) {
  return {
    name: 'gitleaks',
    version: '8.30.1',
    route: 'path',
    commands: ['gitleaks dir'],
    status: 'ran',
    reason: null,
    detail: null,
    ...count,
    output: 'baseline/gitleaks.json',
  };
}

// endregion | Helpers

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { COMMAND_NAMES, runCli } from '../cli.ts';
import { JOURNAL_FILE, readJournal } from '../journal.ts';
import { JOURNALED_COMMANDS } from '../journal-derive.ts';
import type { RunJournalEntry } from '../journal-schemas.ts';
import { readRunRecord } from '../run-record.ts';
import { QueueFileSchema } from '../schemas.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';

const CONTEXT = buildContext('/nowhere');

/** The commands that do not change a run, and `journal`, which appends its own entry. */
const UNJOURNALED_COMMANDS = [
  'init-run',
  'journal',
  'locate-run',
  'preflight',
  'schema',
  'show',
  'stage-semgrep-rules',
  'status',
  'validate',
];

describe('the journaled commands', () => {
  it('cover every command except the ones that do not change a run', () => {
    const journaledCommands = Object.keys(JOURNALED_COMMANDS);

    expect([...journaledCommands, ...UNJOURNALED_COMMANDS].toSorted()).toEqual([...COMMAND_NAMES].toSorted());
  });
});

describe('clock', () => {
  it('journals the stage that it starts and ends, and nothing for a refused stamp', () => {
    const runDir = path.join(makeScratchDir('security-journal-'), 'run');
    run('clock', runDir, '--stage', '1', '--event', 'start');
    run('clock', runDir, '--stage', '1', '--event', 'end');

    expect(run('clock', runDir, '--stage', '1', '--event', 'end')).toMatchObject({ ok: false });
    expect(summarize(readJournal(runDir))).toEqual([
      ['stage-started', '1', []],
      ['stage-ended', '1', []],
    ]);
  });
});

describe('coverage', () => {
  it('journals each lens report and its findings once, however often coverage runs', () => {
    const runDir = buildRun({
      files: { 'app/a.ts': 'export {};\n' },
      reports: { top10: buildLensReport({ findings: [buildFinding({ id: 'F01', file: 'app/a.ts', startLine: 2 })] }) },
    });
    run('coverage', runDir);
    run('coverage', runDir);

    const entries = readJournal(runDir);
    expect(entries.map(({ type }) => type)).toEqual([
      'coverage-computed',
      'lens-report-received',
      'lens-finding',
      'coverage-computed',
    ]);
    expect(entries[0]?.data).toMatchObject({ counts: { reports: 1 } });
    expect(entries[1]?.data).toMatchObject({ counts: { findings: 1 } });
    expect(entries[2]?.subjects).toEqual(['top10/F01', 'app/a.ts:2']);
  });
});

describe('merge', () => {
  it('journals the decisions, each lead that it dismisses, and each merged item by location', () => {
    const entries = readJournal(buildReviewedRun());

    expect(entries.filter(({ type }) => type === 'lead-dismissed')).toMatchObject([
      { subjects: ['semgrep-01', expect.any(String)], data: { tool: 'semgrep', reasonFile: 'baseline/semgrep.json' } },
    ]);

    expect(entries.filter(({ type }) => type === 'overlap-joined').map(({ subjects }) => subjects)).toEqual([
      ['top10/F01', 'supplementary/F01'],
    ]);
    expect(entries.filter(({ type }) => type === 'item-merged').map(({ subjects }) => subjects[0])).toEqual([
      'M01',
      'M02',
      'M03',
    ]);
  });
});

describe('pii-scan and dispose-lead', () => {
  it('journal each result and each dismissal by location, without the value or the reason', () => {
    const runDir = buildRun({
      files: { 'app/a.ts': 'const contact = "jane.doe@example.org";\n' },
      results: { semgrep: [buildLead('semgrep-01')] },
    });
    run('pii-scan', runDir);
    run('dispose-lead', runDir, '--id', 'semgrep-01', '--reason', 'The input is a constant.');

    const entries = readJournal(runDir);
    expect(summarize(entries)).toEqual([
      ['scanner-ran', null, ['personal-data']],
      ['personal-data-result', null, ['personal-data-01', 'app/a.ts:1']],
      ['lead-dismissed', null, ['semgrep-01', 'app/a.ts:3']],
    ]);
    const record = readFileSync(path.join(runDir, JOURNAL_FILE), 'utf8');
    expect(record).not.toContain('jane.doe');
    expect(record).not.toContain('constant');
  });
});

describe('a retest', () => {
  it('journals the earlier run by its counts and each carried finding', () => {
    const runDir = buildRun({
      files: { 'app/a.ts': 'export {};\n' },
      reports: {
        top10: buildLensReport({
          filesRead: ['app/a.ts'],
          findings: [buildFinding({ id: 'F01', file: 'app/a.ts', startLine: 2 })],
        }),
      },
    });
    const earlierDir = buildReportedRun();
    run('earlier-run', runDir, '--earlier', earlierDir, '--brief', BRIEF_FILE);
    expect(run('merge', runDir, '--brief', BRIEF_FILE, '--carry', 'M03=top10/F01')).toMatchObject({ ok: true });
    const entries = readJournal(runDir);

    expect(entries.find(({ type }) => type === 'earlier-run-recorded')?.data).toEqual({
      stage: null,
      counts: { findings: 2 },
      lastNumber: 3,
    });
    expect(entries.find(({ type }) => type === 'finding-carried')?.subjects).toEqual(['M03', 'top10/F01']);
    expect(readFileSync(path.join(runDir, JOURNAL_FILE), 'utf8')).not.toContain(earlierDir);
  });
});

describe('reading-depth', () => {
  it('journals the depth, without the reason or the reviewer', () => {
    const runDir = buildReviewedRun({ readingDepth: 'risk-based' });
    const entry = readJournal(runDir).find(({ type }) => type === 'reading-depth-set');

    expect(entry?.data).toEqual({ stage: null, depth: 'risk-based', reasonFile: 'run.json' });
    expect(readFileSync(path.join(runDir, JOURNAL_FILE), 'utf8')).not.toContain('Ada');
  });
});

describe('the stage 5 commands', () => {
  it('journal each refutation once and each recommendation, guide, and challenge when it arrives', () => {
    const runDir = buildCompleteQueueRun();
    const entries = readJournal(runDir);
    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    const findingRows = queue.rows.filter(({ type }) => type === 'finding').map(({ id }) => id);

    expect(listSubjects(entries, 'refutation-received')).toEqual(findingRows);
    expect(listSubjects(entries, 'challenge-received')).toEqual(findingRows);
    expect(listSubjects(entries, 'recommendation-recorded')).toEqual(
      queue.rows.filter(({ recommendation }) => recommendation !== null).map(({ id }) => id),
    );
    expect(listSubjects(entries, 'reading-guide-received')).toEqual(['app/auth/session.ts']);
    expect(entries.filter(({ type }) => type === 'queue-built')).toHaveLength(2);
    expect(entries.map(({ type }) => type)).toEqual(
      expect.arrayContaining(['challenges-batched', 'reading-guides-batched']),
    );
  });
});

describe('report', () => {
  it('journals each disposition and the report', () => {
    const runDir = buildCompleteQueueRun();
    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    const items = queue.rows.map(({ id }) =>
      id === 'M03'
        ? { row: id, disposition: 'changed', likelihood: 3, impact: 3, condition: null, reason: 'Any user.' }
        : { row: id, disposition: 'confirmed', reason: 'Read it.' },
    );
    writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items }));
    writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(buildReportNotes()));

    const templateFlags = ['--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE];
    expect(run('report', runDir, ...templateFlags)).toMatchObject({ ok: true });
    const entries = readJournal(runDir);
    const disposed = queue.rows.filter(({ type }) => type !== 'sensitive-code').map(({ id }) => id);
    expect(listSubjects(entries, 'disposition-recorded')).toEqual(disposed);
    const sensitive = queue.rows.filter(({ type }) => type === 'sensitive-code').map(({ id }) => id);
    expect(sensitive).not.toEqual([]);
    expect(listSubjects(entries, 'attestation-recorded')).toEqual(sensitive);
    expect(entries.at(-1)?.type).toBe('report-rendered');
  });
});

describe('a journal that the helper cannot read', () => {
  it('fails the command as journal-failed after the command has applied its change', () => {
    const runDir = path.join(makeScratchDir('security-journal-'), 'run');
    run('clock', runDir, '--stage', '0', '--event', 'start');
    writeFileSync(path.join(runDir, JOURNAL_FILE), 'not json\n');

    expect(run('clock', runDir, '--stage', '0', '--event', 'end')).toMatchObject({
      ok: false,
      error: 'journal-failed',
    });
    expect(readRunRecord(runDir).stages[0]?.end).toBeDefined();
  });
});

// region | Helpers

/** Builds a semgrep lead at `app/a.ts:3`. */
function buildLead(id: string) {
  return {
    id,
    tool: 'semgrep',
    rule: 'rule-a',
    file: 'app/a.ts',
    startLine: 3,
    endLine: 3,
    commit: null,
    reference: null,
    severity: null,
    detail: null,
    disposition: 'lead' as const,
    reason: null,
  };
}

/** Returns the first subject of each entry of one type. */
function listSubjects(entries: readonly RunJournalEntry[], type: string): (string | undefined)[] {
  return entries.filter((entry) => entry.type === type).map(({ subjects }) => subjects[0]);
}

/** Runs a command against the run directory. */
function run(command: string, runDir: string, ...flags: string[]) {
  return runCli([command, '--run-dir', runDir, ...flags], CONTEXT);
}

/** Returns each entry's type, stage, and subjects. */
function summarize(entries: readonly RunJournalEntry[]): [string, string | null, readonly string[]][] {
  return entries.map(({ type, data, subjects }) => [type, data.stage, subjects]);
}

// endregion | Helpers

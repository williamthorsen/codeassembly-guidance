import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { QueueFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReviewedRun, REFUTATION } from '../test-utils/build-reviewed-run.ts';

const CONTEXT = buildContext('/nowhere');
const REHEARSAL_FLAGS = ['--sensitive', 'app/auth/', '--unread-reason', 'scripts=Build scripts were out of time.'];

describe('queue', () => {
  it('puts a row in the queue for every trigger and records the queue in the run record', () => {
    const runDir = buildReviewedRun();

    const result = runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    expect(result).toEqual({
      ok: true,
      output: 'queue.json',
      markdown: 'queue.md',
      counts: { finding: 3, 'dismissed-lead': 1, 'untraced-flow': 1, 'sensitive-code': 1, coverage: 1 },
      rows: [
        { id: 'M01', type: 'finding' },
        { id: 'M02', type: 'finding' },
        { id: 'M03', type: 'finding' },
        { id: 'semgrep-01', type: 'dismissed-lead' },
        { id: 'U01', type: 'untraced-flow' },
        { id: 'C01', type: 'sensitive-code' },
        { id: 'G01', type: 'coverage' },
      ],
      recommended: 0,
      sensitiveFiles: [{ file: 'app/auth/session.ts', rows: ['C01'], items: ['M01'] }],
    });
    const queue = readQueue(runDir);
    expect(queue.rows.find((row) => row.id === 'C01')).toMatchObject({
      path: 'app/auth',
      files: ['app/auth/session.ts'],
      items: ['M01'],
      reports: ['supplementary'],
      byFile: [{ file: 'app/auth/session.ts', items: ['M01'], reports: ['supplementary'] }],
      reading: null,
    });
    expect(queue.rows.find((row) => row.id === 'G01')).toMatchObject({
      directory: 'scripts',
      files: ['scripts/build.ts'],
      reason: 'Build scripts were out of time.',
    });
    expect(readRunRecord(runDir).queue).toEqual({
      output: 'queue.json',
      markdown: 'queue.md',
      sensitive: ['app/auth'],
      unreadReasons: { scripts: 'Build scripts were out of time.' },
      recommendations: null,
      counts: { finding: 3, 'dismissed-lead': 1, 'untraced-flow': 1, 'sensitive-code': 1, coverage: 1 },
    });
  });

  it('renders each row with the fields that the brief lists, conditions in words', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [
      { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
      { row: 'M03', disposition: 'changed', likelihood: 3, impact: 3, condition: null, reason: 'Any user.' },
    ]);

    runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain(
      '| M02 | OWASP Top 10:2025 A05 | app/db.ts:3 | The handler returns any account without checking its owner. | medium (L1×I3) | high | disputed: low (L1×I2) | The query is parameterized \\| escaped. (from memory) | rejected: The refuter is right. |',
    );
    expect(markdown).toContain(
      '| critical (L3×I3); high (L2×I3), when the victim is an admin | medium | upheld: high (L2×I3), when the victim is an admin | No owner check. | changed to critical (L3×I3): Any user. |',
    );
    expect(markdown).toContain(
      '| semgrep-01 | semgrep | rule | app/server.ts:1 | top10: The input is a constant. | — |',
    );
    expect(markdown).toContain('| U01 | app/queue.ts:8 | The job leaves the process. | M03 | yes | — |');
    expect(markdown).toContain(
      '### C01: app/auth\n\nReading note: —\n\n| File | Findings | Read by |\n| --- | --- | --- |\n| app/auth/session.ts | M01 | supplementary |',
    );
    expect(markdown).toContain('| G01 | scripts | 1 | Build scripts were out of time. | — |');
    expect(readRunRecord(runDir).queue?.recommendations).toBe('recommendations.json');
  });

  it('puts the sensitive code after the findings, and opens every section with why its rows are queued', () => {
    const runDir = buildReviewedRun();

    runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    const headings = markdown
      .matchAll(/^## (.+)$/gm)
      .map(([, heading]) => heading)
      .toArray();
    expect(headings).toEqual(['Findings', 'Sensitive code', 'Dismissed leads', 'Untraced flows', 'Coverage']);
    for (const section of markdown.split(/^## /m).slice(1)) {
      expect(section.split('\n\n', 2)[1]).toMatch(/^Each .+ is queued .+`confirmed` .+`rejected` /);
    }
    expect(markdown).toContain('accepting the queue as recommended does not dispose of it');
    expect(markdown).toContain("`confirmed` attests that the reviewer read the row's files");
  });

  it('lists each sensitive file once, those without findings first, in queue.md and the result', () => {
    const runDir = buildReviewedRun();
    const flags = ['--sensitive', 'app/auth', '--sensitive', '.', '--unread-reason', 'scripts=Out of time.'];

    const result = runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT);

    expect(result).toMatchObject({
      ok: true,
      sensitiveFiles: [
        { file: 'scripts/build.ts', rows: ['C02'], items: [] },
        { file: 'app/auth/session.ts', rows: ['C01', 'C02'], items: ['M01'] },
        { file: 'app/db.ts', rows: ['C02'], items: ['M02'] },
        { file: 'app/server.ts', rows: ['C02'], items: ['M03'] },
      ],
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    const c02 = markdown.slice(markdown.indexOf('### C02: .'));
    const files = c02
      .matchAll(/^\| ((?:app|scripts)\/\S+) \|/gm)
      .map(([, file]) => file)
      .toArray();
    expect(files).toEqual(['scripts/build.ts', 'app/auth/session.ts', 'app/db.ts', 'app/server.ts']);
    expect(c02).toContain('| scripts/build.ts | — | no lens report |');
  });

  it('leaves the coverage section out of a review at full depth, whose coverage is complete', () => {
    const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });
    updateRunRecord(runDir, ({ readingDepth: _readingDepth, ...record }) =>
      record.coverage === undefined
        ? record
        : { ...record, coverage: { ...record.coverage, complete: true, groups: [] } },
    );

    expect(runCli(['queue', '--run-dir', runDir, '--unread-reason', 'scripts=x'], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true, counts: { coverage: 0 } });
    expect(readFileSync(path.join(runDir, 'queue.md'), 'utf8')).not.toContain('## Coverage');
  });

  it('refuses a review at full depth whose recorded coverage is incomplete', () => {
    const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });
    updateRunRecord(runDir, ({ readingDepth: _readingDepth, ...record }) => record);

    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'incomplete-coverage' });
  });

  describe('a review at a risk-based depth', () => {
    it('queues each group of unread files with its reason, and states the depth', () => {
      const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });

      expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({
        ok: false,
        error: 'missing-unread-reasons',
        directories: ['scripts'],
      });
      expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
        ok: true,
        counts: { coverage: 1 },
      });
      const queue = readQueue(runDir);
      expect(queue.readingDepth).toEqual({ depth: 'risk-based', reason: 'Out of time.' });
      expect(queue.rows.find((row) => row.id === 'G01')).toMatchObject({
        directory: 'scripts',
        reason: 'Build scripts were out of time.',
      });
      const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
      expect(markdown).toContain('purpose: review, reading depth: risk-based (Out of time.).');
      expect(markdown).toContain('## Coverage\n');
    });

    it('queues no coverage rows when coverage is complete, and still states the depth', () => {
      const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });
      updateRunRecord(runDir, (record) =>
        record.coverage === undefined
          ? record
          : { ...record, coverage: { ...record.coverage, complete: true, groups: [] } },
      );

      expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true, counts: { coverage: 0 } });
      expect(readFileSync(path.join(runDir, 'queue.md'), 'utf8')).toContain('reading depth: risk-based (Out of time.)');
    });
  });

  it('replaces the queue on a second run, keeping the row IDs', () => {
    const runDir = buildReviewedRun();
    runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);
    writeRecommendations(runDir, [{ row: 'U01', disposition: 'rejected', reason: 'Trace it.' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: true,
      recommended: 1,
    });
    expect(readQueue(runDir).rows.find((row) => row.id === 'U01')?.recommendation).toEqual({
      disposition: 'rejected',
      reason: 'Trace it.',
    });
  });

  it('puts each reading note on its sensitive-code row, without a recommendation', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [], [{ row: 'C01', note: 'M01 is in the session cookie; read its flags.' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: true,
      recommended: 0,
    });
    expect(readQueue(runDir).rows.find((row) => row.id === 'C01')).toMatchObject({
      reading: 'M01 is in the session cookie; read its flags.',
      recommendation: null,
    });
  });

  it('refuses a reading note for a row that the queue does not contain', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [], [{ row: 'C02', note: 'n' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it.each([
    ['a missing refutation', { refutation: null }, REHEARSAL_FLAGS, 'missing-refutation'],
    [
      'a refutation without every item',
      { refutation: { items: REFUTATION.items.slice(1) } },
      REHEARSAL_FLAGS,
      'invalid-input',
    ],
    ['a group of unread files without a reason', {}, ['--sensitive', 'app/auth'], 'missing-unread-reasons'],
    [
      'a reason for a directory without unread files',
      {},
      [...REHEARSAL_FLAGS, '--unread-reason', 'app=x'],
      'invalid-args',
    ],
    ['a sensitive path that covers no exported file', {}, [...REHEARSAL_FLAGS, '--sensitive', 'lib'], 'invalid-args'],
    ['a sensitive path given twice', {}, [...REHEARSAL_FLAGS, '--sensitive', 'app/auth'], 'invalid-args'],
  ] as const)('refuses %s and writes nothing', (_label, options, flags, error) => {
    const runDir = buildReviewedRun(options);

    expect(runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT)).toMatchObject({ ok: false, error });
    expect(existsSync(path.join(runDir, 'queue.json'))).toBe(false);
    expect(readRunRecord(runDir).queue).toBeUndefined();
  });

  it.each([
    ['an unknown row', { row: 'M09', disposition: 'confirmed', reason: 'x' }],
    [
      '`changed` on a row that is not a finding',
      { row: 'U01', disposition: 'changed', likelihood: 1, impact: 1, reason: 'x' },
    ],
    ['`confirmed` on an item with two severities', { row: 'M03', disposition: 'confirmed', reason: 'x' }],
    ['`confirmed` on sensitive code', { row: 'C01', disposition: 'confirmed', reason: 'x' }],
  ])('refuses a recommendation for %s', (_label, entry) => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [entry]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('reports missing-merge before a merge', () => {
    const runDir = buildReviewedRun();
    updateRunRecord(runDir, ({ merge: _merge, ...record }) => record);

    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'missing-merge' });
  });

  it('reports missing-coverage before coverage', () => {
    const runDir = buildReviewedRun();
    updateRunRecord(runDir, ({ coverage: _coverage, ...record }) => record);

    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'missing-coverage' });
  });
});

// region | Helpers

/** Reads and validates the run directory's `queue.json`. */
function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

/** Writes `recommendations.json` with the entries and any reading notes. */
function writeRecommendations(
  runDir: string,
  items: ReadonlyArray<Record<string, unknown>>,
  reading?: ReadonlyArray<Record<string, unknown>>,
): void {
  writeFileSync(path.join(runDir, 'recommendations.json'), JSON.stringify({ items, reading }));
}

// endregion | Helpers

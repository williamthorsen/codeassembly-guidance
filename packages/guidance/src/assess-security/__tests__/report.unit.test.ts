import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';

const CONTEXT = buildContext('/nowhere');

/** A disposition of every row of the rehearsal queue that `queueRun` builds. */
const DISPOSITIONS = [
  { row: 'M01', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
  { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
  {
    row: 'M03',
    disposition: 'changed',
    likelihood: 3,
    impact: 3,
    condition: null,
    reason: 'Any user.',
    reviewer: 'Bo',
  },
  { row: 'semgrep-01', disposition: 'confirmed', reason: 'A constant.' },
  { row: 'U01', disposition: 'confirmed', reason: 'The queue is out of scope.' },
  { row: 'C01', disposition: 'confirmed', reason: 'Read in full.' },
  { row: 'G01', disposition: 'confirmed', reason: 'Build scripts do not ship.' },
];

describe('report', () => {
  it('refuses while any row lacks a disposition, and writes nothing', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS.slice(0, 5));

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({
      ok: false,
      error: 'undisposed-items',
      rows: ['C01', 'G01'],
    });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
    expect(readRunRecord(runDir).report).toBeUndefined();
  });

  it('holds a sensitive-code row that has a reading note until the reviewer disposes of it by ID', () => {
    const runDir = queueRun({
      recommendations: DISPOSITIONS.filter(({ row }) => row !== 'C01').map(({ reviewer: _r, ...entry }) => entry),
      reading: [{ row: 'C01', note: 'Read the session cookie.' }],
    });
    const asRecommended = DISPOSITIONS.filter(({ row }) => row !== 'C01');
    writeDispositions(runDir, asRecommended);

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({
      ok: false,
      error: 'undisposed-items',
      rows: ['C01'],
    });

    writeDispositions(runDir, DISPOSITIONS);

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true });
    const c01 = readRunRecord(runDir).report?.dispositions.find(({ row }) => row === 'C01');
    expect(c01).toMatchObject({ disposition: 'confirmed', acceptedRecommendation: null });
  });

  it('records each disposition with its reviewer, resolved severity, and whether it followed the recommendation', () => {
    const runDir = queueRun({
      recommendations: [
        { row: 'M02', disposition: 'rejected', reason: 'Parameterized.' },
        { row: 'M03', disposition: 'changed', likelihood: 3, impact: 3, condition: null, reason: 'Any user.' },
        { row: 'U01', disposition: 'rejected', reason: 'Trace it.' },
      ],
    });
    writeDispositions(runDir, DISPOSITIONS);

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true, output: 'report.md' });

    const dispositions = readRunRecord(runDir).report?.dispositions ?? [];
    expect(
      dispositions.map(({ row, reviewer, acceptedRecommendation }) => [row, reviewer, acceptedRecommendation]),
    ).toEqual([
      ['M01', 'Ada', null],
      ['M02', 'Ada', true],
      ['M03', 'Bo', true],
      ['semgrep-01', 'Ada', null],
      ['U01', 'Ada', false],
      ['C01', 'Ada', null],
      ['G01', 'Ada', null],
    ]);
    expect(dispositions[0]?.severity).toEqual({ likelihood: 2, impact: 3, severity: 'high', condition: null });
    expect(dispositions[1]?.severity).toBeNull();
    expect(dispositions[2]?.severity).toEqual({ likelihood: 3, impact: 3, severity: 'critical', condition: null });
  });

  it("renders the brief's stage 6 headings in order, with the findings by label and the risk matrix", () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    const result = runCli(['report', '--run-dir', runDir], CONTEXT);

    expect(result).toMatchObject({
      purpose: 'rehearsal',
      deliverable: false,
      readingDepth: { depth: 'full', reason: null },
      findings: [
        {
          label: 'OWASP Top 10:2025',
          items: [{ id: 'M03', entry: 'A01', severity: 'critical', disposition: 'changed' }],
        },
        { label: 'Supplementary', items: [{ id: 'M01', entry: 'S07', severity: 'high', disposition: 'confirmed' }] },
      ],
      matrix: { '2x3': ['M01'], '3x3': ['M03'], '1x3': [] },
      coverage: {
        counts: { readableFiles: 4, filesRead: 3 },
        complete: false,
        groups: [{ id: 'G01', directory: 'scripts', count: 1 }],
      },
    });
    expect(result).toMatchObject({
      findings: [{ items: [{ sources: [{ reference: 'supplementary/F01' }, { reference: 'top10/F01' }] }] }, {}],
    });
    const markdown = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    const headings = markdown.split('\n').filter((line) => line.startsWith('#'));
    expect(headings).toEqual([
      '# Security review report',
      '## Findings, by label',
      '### OWASP Top 10:2025',
      '### Supplementary',
      '## Risk matrix',
      '## Coverage',
      '## Other queue items, as disposed',
    ]);
    expect(markdown).toContain('for a rehearsal. It records data about the procedure and is not deliverable.');
    expect(markdown).toContain('| M03 | A01 | critical (L3×I3) | app/server.ts:10-12 |');
    expect(markdown).toContain('| **High (3)** |  |  | M03 |');
    expect(markdown).toContain('| **Medium (2)** |  |  | M01 |');
    expect(markdown).toContain('| G01 | scripts | 1 | confirmed | Build scripts do not ship. |');
    expect(markdown).toContain(
      '| M02 | finding | OWASP Top 10:2025 A05 at app/db.ts:3 | rejected | The refuter is right. | Ada |',
    );
  });

  it('keeps the report of a review at a risk-based depth deliverable, and states the depth and its reason', () => {
    const runDir = queueRun({ run: { purpose: 'review', readingDepth: 'risk-based' } });
    writeDispositions(runDir, DISPOSITIONS);

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({
      ok: true,
      purpose: 'review',
      deliverable: true,
      readingDepth: { depth: 'risk-based', reason: 'Out of time.' },
      coverage: { complete: false, groups: [{ id: 'G01', directory: 'scripts', disposition: 'confirmed' }] },
    });
    const markdown = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    expect(markdown).toContain('for a review, at a risk-based reading depth: Out of time.\n');
    expect(markdown).toContain('| G01 | scripts | 1 | confirmed | Build scripts do not ship. |');
  });

  it('writes the report to --out, and replaces it on a second run', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    const out = path.join(makeScratchDir('security-report-'), 'deliverable.md');
    runCli(['report', '--run-dir', runDir], CONTEXT);

    expect(runCli(['report', '--run-dir', runDir, '--out', out], CONTEXT)).toMatchObject({ ok: true, output: out });
    expect(readFileSync(out, 'utf8')).toContain('# Security review report');
    expect(readRunRecord(runDir).report?.output).toBe(out);
    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it.each([
    ['an unknown row', { row: 'M09', disposition: 'confirmed', reason: 'x' }],
    [
      '`changed` on a row that is not a finding',
      { row: 'C01', disposition: 'changed', likelihood: 1, impact: 1, reason: 'x' },
    ],
    ['`confirmed` on an item with two severities', { row: 'M03', disposition: 'confirmed', reason: 'x' }],
  ])('refuses a disposition for %s', (_label, entry) => {
    const runDir = queueRun();
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== entry.row && row !== 'M03'), entry]);

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'invalid-input' });
  });

  it('lists the traces that a closing read closed beside the findings that depended on them', () => {
    const runDir = queueRun({ run: { closeFlow: true } });
    writeDispositions(
      runDir,
      DISPOSITIONS.filter(({ row }) => row !== 'U01'),
    );

    expect(runCli(['report', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true });

    const markdown = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    expect(markdown).toContain('| Traces closed in review |');
    expect(markdown).toContain('The worker checks the owner.');
  });

  it('reports missing-queue before a queue', () => {
    expect(runCli(['report', '--run-dir', buildReviewedRun()], CONTEXT)).toMatchObject({
      ok: false,
      error: 'missing-queue',
    });
  });
});

// region | Helpers

/**
 * Builds a run, a rehearsal unless the options say otherwise, and its queue, with any recommendations and reading notes
 * given.
 */
function queueRun(
  options: {
    recommendations?: ReadonlyArray<Record<string, unknown>>;
    reading?: ReadonlyArray<Record<string, unknown>>;
    run?: Parameters<typeof buildReviewedRun>[0];
  } = {},
): string {
  const { recommendations = [], reading, run = {} } = options;
  const runDir = buildReviewedRun(run);
  if (recommendations.length > 0 || reading !== undefined) {
    writeFileSync(path.join(runDir, 'recommendations.json'), JSON.stringify({ items: recommendations, reading }));
  }
  const flags = ['--sensitive', 'app/auth', '--unread-reason', 'scripts=Out of time.'];
  const result = runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT);
  if (!result.ok) throw new Error(`queue failed: ${result.message}`);
  return runDir;
}

/** Writes `dispositions.json` with the entries, by the reviewer Ada unless an entry names another. */
function writeDispositions(runDir: string, items: ReadonlyArray<Record<string, unknown>>): void {
  writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items }));
}

// endregion | Helpers

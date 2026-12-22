import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';
import { readReport } from '../test-utils/read-run-file.ts';
import { recordBrief } from '../test-utils/record-brief.ts';
import { DISPOSITIONS, queueRun, report, writeDispositions } from '../test-utils/report-fixtures.ts';

const CONTEXT = buildContext('/nowhere');

describe('report', () => {
  it('refuses while any row lacks a disposition, and writes nothing', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS.slice(0, 4));

    expect(report(runDir)).toMatchObject({ ok: false, error: 'undisposed-items', rows: ['U01', 'G01'] });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
    expect(readRunRecord(runDir).report).toBeUndefined();
  });

  it('refuses with missing-report-notes before the notes exist', () => {
    const runDir = queueRun({ notes: null });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'missing-report-notes' });
  });

  it('requires --template', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    expect(runCli(['report', '--run-dir', runDir, '--brief', BRIEF_FILE], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('refuses a run that neither records nor is given a brief', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    const argv = ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default')];

    expect(runCli(argv, CONTEXT)).toMatchObject({ ok: false, error: 'missing-brief', path: null });
  });

  it('renders the report from the brief that the run record records', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    recordBrief(runDir);
    const argv = ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default')];

    expect(runCli(argv, CONTEXT)).toMatchObject({ ok: true });
  });

  it('reports a sensitive file that no attestation names as unread, without refusing', () => {
    const runDir = queueRun({ sensitive: ['app'] });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: true });
    expect(readRunRecord(runDir).report?.attestations).toEqual([
      { row: 'C01', files: ['app/auth/session.ts'], filesRead: [], reviewer: 'Ada' },
      { row: 'C02', files: ['app/auth/session.ts', 'app/db.ts', 'app/server.ts'], filesRead: [], reviewer: 'Ada' },
    ]);
    expect(readReport(runDir)).toContain('| C01 | app/auth | — | app/auth/session.ts |');
  });

  it('attests every file of a row named by its ID, and a file named by its path in each row that covers it', () => {
    const runDir = queueRun({ sensitive: ['app'] });
    writeDispositions(runDir, DISPOSITIONS, ['C01', 'app/db.ts']);

    expect(report(runDir)).toMatchObject({ ok: true });
    const attestations = readRunRecord(runDir).report?.attestations ?? [];
    expect(attestations.map(({ row, filesRead }) => [row, filesRead])).toEqual([
      ['C01', ['app/auth/session.ts']],
      ['C02', ['app/auth/session.ts', 'app/db.ts']],
    ]);
    expect(readRunRecord(runDir).report?.dispositions.map(({ row }) => row)).not.toContain('C01');
    const markdown = readReport(runDir);
    expect(markdown).toContain('| C01 | app/auth | all files (1), by Ada | — |');
    expect(markdown).toContain('| C02 | app | app/auth/session.ts, app/db.ts, by Ada | app/server.ts |');
  });

  it.each([
    ['a directory', 'app/auth'],
    ['a file outside the sensitive code', 'scripts/build.ts'],
    ['an unknown row', 'C09'],
  ])('refuses an attestation that names %s', (_label, entry) => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS, [entry]);

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain(entry);
  });

  it.each([
    ['confirmed', ['app/auth/session.ts']],
    ['rejected', []],
  ])("reads an earlier helper's `%s` sensitive-code entry as an attestation", (disposition, filesRead) => {
    const runDir = queueRun();
    writeDispositions(runDir, [...DISPOSITIONS, { row: 'C01', disposition, reason: 'Read in full.', reviewer: 'Bo' }]);

    expect(report(runDir)).toMatchObject({ ok: true });
    const record = readRunRecord(runDir).report;
    expect(record?.attestations).toEqual([{ row: 'C01', files: ['app/auth/session.ts'], filesRead, reviewer: 'Bo' }]);
    expect(record?.dispositions.map(({ row }) => row)).not.toContain('C01');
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

    expect(report(runDir)).toMatchObject({ ok: true, output: 'report.md' });

    const dispositions = readRunRecord(runDir).report?.dispositions ?? [];
    expect(
      dispositions.map(({ row, reviewer, acceptedRecommendation }) => [row, reviewer, acceptedRecommendation]),
    ).toEqual([
      ['M01', 'Ada', null],
      ['M02', 'Ada', true],
      ['M03', 'Bo', true],
      ['semgrep-01', 'Ada', null],
      ['U01', 'Ada', false],
      ['G01', 'Ada', null],
    ]);
    expect(dispositions[0]?.severity).toEqual({ likelihood: 2, impact: 3, severity: 'high', condition: null });
    expect(dispositions[1]?.severity).toBeNull();
    expect(dispositions[2]?.severity).toEqual({ likelihood: 3, impact: 3, severity: 'critical', condition: null });
  });

  it.each([
    [
      'one finding',
      [{ row: 'M03', disposition: 'consolidated', into: ['M01'], reason: 'The same flaw as M01.' }],
      { M01: 'critical' },
    ],
    [
      'two findings',
      [
        { row: 'M02', disposition: 'confirmed', reason: 'The query is concatenated.' },
        { row: 'M03', disposition: 'consolidated', into: ['M01', 'M02'], reason: 'The same flaw as M01 and M02.' },
      ],
      { M01: 'critical', M02: 'critical' },
    ],
  ])('consolidates a finding into %s, which each take its higher headline severity', (_label, entries, expected) => {
    const runDir = queueRun();
    const rows = new Set(entries.map(({ row }) => row));
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => !rows.has(row)), ...entries]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const dispositions = readRunRecord(runDir).report?.dispositions ?? [];
    expect(dispositions.find(({ row }) => row === 'M03')).toMatchObject({
      disposition: 'consolidated',
      severity: null,
      into: entries.at(-1)?.into,
    });
    for (const [row, severity] of Object.entries(expected)) {
      expect(dispositions.find((disposition) => disposition.row === row)?.severity).toEqual({
        likelihood: 3,
        impact: 3,
        severity,
        condition: null,
      });
    }
  });

  it('keeps the severity of an absorber at the same or a higher level than the consolidated finding', () => {
    const runDir = queueRun();
    const entries = [
      { row: 'M01', disposition: 'consolidated', into: ['M03'], reason: 'The same flaw as M03.' },
      { row: 'M02', disposition: 'consolidated', into: ['M03'], reason: 'The same flaw as M03.' },
      { row: 'M03', disposition: 'changed', likelihood: 3, impact: 2, condition: null, reason: 'Any user.' },
    ];
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => !row.startsWith('M')), ...entries]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const m03 = readRunRecord(runDir).report?.dispositions.find(({ row }) => row === 'M03');
    expect(m03?.severity).toEqual({ likelihood: 3, impact: 2, severity: 'high', condition: null });
  });

  it("lists a consolidated finding's locations under its absorber, and neither as a finding nor as rejected", () => {
    const runDir = queueRun();
    const consolidated = { row: 'M03', disposition: 'consolidated', into: ['M01'], reason: 'The same flaw as M01.' };
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== 'M03'), consolidated]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const markdown = readReport(runDir);
    const m01 = markdown.slice(
      markdown.indexOf('### M01'),
      markdown.indexOf('\n### ', markdown.indexOf('### M01') + 1),
    );
    expect(m01).toContain('- **Severity**: critical, likelihood 3 × impact 3');
    expect(m01).toMatch(/- \*\*Locations\*\*: .*app\/auth\/session\.ts.*app\/server\.ts/);
    expect(markdown).not.toContain('### M03');
    expect(markdown).not.toMatch(/\| M03 \|/);
    expect(markdown).toContain('| U01 | app/queue.ts:8: The job leaves the process. | M01 |');
  });

  it('refuses a disposition that consolidates a finding into a rejected one', () => {
    const runDir = queueRun();
    const consolidated = { row: 'M03', disposition: 'consolidated', into: ['M02'], reason: 'The same flaw as M02.' };
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== 'M03'), consolidated]);

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain('M03 is consolidated into M02, which is itself rejected');
  });

  it('writes the report to --out, and replaces it on a second run', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    const out = path.join(makeScratchDir('security-report-'), 'deliverable.md');
    report(runDir);

    expect(report(runDir, { extra: ['--out', out] })).toMatchObject({ ok: true, output: out });
    expect(readFileSync(out, 'utf8')).toContain('# Security review report');
    expect(readRunRecord(runDir).report?.output).toBe(out);
    expect(runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it.each([
    ['an unknown row', { row: 'M09', disposition: 'confirmed', reason: 'x' }],
    [
      '`changed` on a row that is not a finding',
      { row: 'C01', disposition: 'changed', likelihood: 1, impact: 1, reason: 'x' },
    ],
  ])('refuses a disposition for %s', (_label, entry) => {
    const runDir = queueRun();
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== entry.row && row !== 'M03'), entry]);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
  });

  it("gives `confirmed` on an item with two severities the item's headline severity", () => {
    const runDir = queueRun();
    const confirmed = { row: 'M03', disposition: 'confirmed', reason: 'Both lenses hold.' };
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== 'M03'), confirmed]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const m03 = readRunRecord(runDir).report?.dispositions.find(({ row }) => row === 'M03');
    expect(m03?.severity).toEqual({ likelihood: 3, impact: 3, severity: 'critical', condition: null });
  });

  it('lists the traces that a closing read closed beside the findings that depended on them', () => {
    const runDir = queueRun({ run: { closeFlow: true } });
    writeDispositions(
      runDir,
      DISPOSITIONS.filter(({ row }) => row !== 'U01'),
    );

    expect(report(runDir)).toMatchObject({ ok: true });

    expect(readReport(runDir)).toContain('**Traces closed in review**:\n\n- The worker checks the owner.');
  });

  it('reports missing-queue before a queue', () => {
    expect(report(buildReviewedRun())).toMatchObject({ ok: false, error: 'missing-queue' });
  });
});

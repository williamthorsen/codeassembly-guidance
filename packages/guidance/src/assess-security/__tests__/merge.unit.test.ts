import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { readChainStatus } from '../chain-status.ts';
import { runCli } from '../cli.ts';
import { readResults } from '../dispose.ts';
import { listReferences, readLensFile } from '../lens-file.ts';
import { appendRecord } from '../records.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import { sealRun } from '../records-seal.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import type { Purpose, ScanResult } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildRuling } from '../test-utils/build-records.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';
import { REPORTS } from '../test-utils/merge-reports.ts';
import { readMerged } from '../test-utils/read-run-file.ts';
import { recordBrief } from '../test-utils/record-brief.ts';

/** The flags of a merge that reads the library's lens files and joins the two reports of the access-control flaw. */
const JOINED_MERGE = ['merge', '--brief', BRIEF_FILE, '--join', 'top10/F01,supplementary/F01'];

const NOW = new Date('2026-12-19T10:00:00.000Z');

/** The seal's options in a run begun before finding texts. */
const NO_TEXTS = { requireTexts: false };

describe('merge', () => {
  it('refuses overlapping findings without a decision, lists them, and writes nothing', () => {
    const runDir = buildRun({ reports: REPORTS });

    const result = runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: false,
      error: 'undecided-overlaps',
      groups: [
        [
          { reference: 'supplementary/F01', label: 'Supplementary S03', file: 'app/server.ts', startLine: 11 },
          { reference: 'top10/F01', label: 'OWASP Top 10:2025 A01', file: 'app/server.ts', startLine: 10 },
        ],
      ],
    });
    expect(existsSync(path.join(runDir, 'merged.json'))).toBe(false);
    expect(readRunRecord(runDir).merge).toBeUndefined();
  });

  it('joins a decided group under the standard label, keeping every severity and the lowest confidence', () => {
    const runDir = buildRun({ reports: REPORTS });

    const result = runCli(
      ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toEqual({
      ok: true,
      output: 'merged.json',
      counts: { items: 2, untracedFlows: 1, closedFlows: 0 },
      joined: [{ id: 'M02', sources: ['supplementary/F01', 'top10/F01'] }],
      observations: 2,
      leads: { dismissed: [], skipped: [] },
    });
    const merged = readMerged(runDir);
    expect(merged.items[1]).toEqual({
      id: 'M02',
      label: 'OWASP Top 10:2025 A01',
      labels: ['Supplementary S03', 'OWASP Top 10:2025 A01'],
      sources: ['supplementary/F01', 'top10/F01'],
      severities: [
        { likelihood: 3, impact: 3, severity: 'critical', condition: null, sources: ['supplementary/F01'] },
        {
          likelihood: 2,
          impact: 3,
          severity: 'high',
          condition: 'when the victim is an admin',
          sources: ['top10/F01'],
        },
      ],
      file: 'app/server.ts',
      startLine: 10,
      endLine: 12,
      locations: [
        { file: 'app/server.ts', startLine: 10, endLine: 12, sources: ['top10/F01'] },
        { file: 'app/server.ts', startLine: 11, endLine: 14, sources: ['supplementary/F01'] },
      ],
      flaw: 'The handler returns any account without checking its owner.',
      confidence: 'medium',
      seenInPassing: false,
    });
    expect(merged.items[0]).toMatchObject({ id: 'M01', file: 'app/db.ts', sources: ['top10/F02'] });
    expect(merged.untraced).toEqual([
      {
        id: 'U01',
        report: 'top10',
        file: 'app/queue.ts',
        line: 8,
        description: 'The job leaves the process.',
        items: ['M02'],
        closableByRead: true,
      },
    ]);
    expect(readRunRecord(runDir).merge).toEqual({
      output: 'merged.json',
      counts: { items: 2, untracedFlows: 1, closedFlows: 0 },
      decisions: { join: [['top10/F01', 'supplementary/F01']], keepApart: [] },
    });
  });

  it('keeps findings apart when told to', () => {
    const runDir = buildRun({ reports: REPORTS });

    const result = runCli(
      ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--keep-apart', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: true, counts: { items: 3 }, joined: [] });
    expect(readMerged(runDir).items.map((item) => item.label)).toEqual([
      'OWASP Top 10:2025 A05',
      'OWASP Top 10:2025 A01',
      'Supplementary S03',
    ]);
  });

  it('decides pairs, not groups: a chain of overlaps needs every overlapping pair decided', () => {
    const runDir = buildRun({
      reports: {
        top10: buildLensReport({
          findings: [
            buildFinding({ id: 'A', startLine: 1, endLine: 5 }),
            buildFinding({ id: 'B', startLine: 5, endLine: 9 }),
            buildFinding({ id: 'C', startLine: 9, endLine: 12 }),
          ],
        }),
      },
    });

    expect(
      runCli(
        ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--keep-apart', 'top10/A,top10/B'],
        buildContext('/nowhere'),
      ),
    ).toMatchObject({
      ok: false,
      error: 'undecided-overlaps',
      groups: [[{ reference: 'top10/B' }, { reference: 'top10/C' }]],
    });
    expect(
      runCli(
        [
          'merge',
          '--brief',
          BRIEF_FILE,
          '--run-dir',
          runDir,
          '--keep-apart',
          'top10/A,top10/B',
          '--keep-apart',
          'top10/B,top10/C',
        ],
        buildContext('/nowhere'),
      ),
    ).toMatchObject({ ok: true, counts: { items: 3 } });
  });

  it.each([
    ['an unknown reference', ['--join', 'top10/F01,top10/F09']],
    ['a group of one', ['--join', 'top10/F01']],
    ['a finding in two join groups', ['--join', 'top10/F01,top10/F02', '--join', 'top10/F01,supplementary/F01']],
    [
      'a pair both joined and kept apart',
      ['--join', 'top10/F01,supplementary/F01', '--keep-apart', 'supplementary/F01,top10/F01'],
    ],
  ])('reports invalid-args for %s', (_label, flags) => {
    const runDir = buildRun({ reports: REPORTS });

    expect(
      runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, ...flags], buildContext('/nowhere')),
    ).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('refuses a second merge on the same run directory', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport({ findings: [buildFinding()] }) } });
    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

    expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  describe('coverage gate', () => {
    it('refuses a review with unread files at full depth, lists the groups, and writes only the coverage', () => {
      const runDir = buildUnreadRun('review');

      expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
        ok: false,
        error: 'incomplete-coverage',
        groups: [{ directory: 'lib', count: 1 }],
      });
      expect(existsSync(path.join(runDir, 'merged.json'))).toBe(false);
      const record = readRunRecord(runDir);
      expect(record.merge).toBeUndefined();
      expect(record.coverage).toMatchObject({ complete: false, groups: [{ directory: 'lib', files: ['lib/b.ts'] }] });
    });

    it('merges the same review once a risk-based depth is recorded', () => {
      const runDir = buildUnreadRun('review');
      runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));
      runCli(
        [
          'reading-depth',
          '--run-dir',
          runDir,
          '--depth',
          'risk-based',
          '--reason',
          'Out of time.',
          '--reviewer',
          'Ada',
        ],
        buildContext('/nowhere'),
      );

      expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
        ok: true,
      });
    });

    it('merges a rehearsal with unread files at full depth', () => {
      expect(
        runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', buildUnreadRun('rehearsal')], buildContext('/nowhere')),
      ).toMatchObject({
        ok: true,
      });
    });
  });

  describe('dismissed leads', () => {
    it('marks each lead dismissed with every report reason, and skips one that already has a disposition', () => {
      const runDir = buildRun({
        reports: {
          a: buildLensReport({ dismissedLeads: [{ id: 'semgrep-01', reason: 'the plugin is not enabled' }] }),
          b: buildLensReport({
            dismissedLeads: [
              { id: 'semgrep-01', reason: 'the parser never takes that path' },
              { id: 'semgrep-02', reason: 'a test fixture' },
            ],
          }),
        },
        results: {
          semgrep: [buildResult('semgrep-01', 'lead'), buildResult('semgrep-02', 'dismissed')],
        },
      });

      const result = runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

      expect(result).toMatchObject({ ok: true, leads: { dismissed: ['semgrep-01'], skipped: ['semgrep-02'] } });
      const [first, second] = readResults(path.join(runDir, 'baseline/semgrep.json')).results;
      expect(first).toMatchObject({
        disposition: 'dismissed',
        reason: 'a: the plugin is not enabled; b: the parser never takes that path',
      });
      expect(second).toMatchObject({ disposition: 'dismissed', reason: 'set earlier' });
    });

    it('reports invalid-input for an unknown lead, before writing anything', () => {
      const runDir = buildRun({
        reports: {
          a: buildLensReport({
            dismissedLeads: [
              { id: 'semgrep-01', reason: 'not reachable' },
              { id: 'semgrep-09', reason: 'not reachable' },
            ],
          }),
        },
        results: { semgrep: [buildResult('semgrep-01', 'lead')] },
      });

      expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
        ok: false,
        error: 'invalid-input',
      });
      expect(readResults(path.join(runDir, 'baseline/semgrep.json')).results[0]?.disposition).toBe('lead');
      expect(existsSync(path.join(runDir, 'merged.json'))).toBe(false);
    });
  });
});

describe('the observations that merge records', () => {
  it("records one observation per item, with its label source's entry, attack path, fix, and references", () => {
    const runDir = buildRun({ reports: REPORTS });

    runCli([...JOINED_MERGE, '--run-dir', runDir], buildContext('/nowhere'));

    const top10 = readLensFile('lenses/owasp-top-10.md', { report: 'top10' }, path.dirname(BRIEF_FILE));
    const a01 = top10.entries.get('A01');
    const observations = readRunRecords(runDir).filter((record) => record.type === 'observation');
    expect(observations.map(({ observation, sources }) => [observation, sources])).toEqual([
      ['O01', ['top10/F02']],
      ['O02', ['supplementary/F01', 'top10/F01']],
    ]);
    expect(observations[1]).toMatchObject({
      by: { kind: 'agent', name: 'assess-security' },
      label: 'OWASP Top 10:2025 A01',
      entry: 'A01',
      file: 'app/server.ts',
      startLine: 10,
      endLine: 12,
      flaw: 'The handler returns any account without checking its owner.',
      attackPath: 'An authenticated user requests another account by ID.',
      fix: 'Check that the account belongs to the session user.',
      references: a01 === undefined ? [] : listReferences(top10, a01),
      carriedFrom: null,
    });
  });

  it('lets a person rule on each observation, seal the run, and read its findings through `status`', () => {
    const runDir = buildRun({ reports: REPORTS });
    runCli([...JOINED_MERGE, '--run-dir', runDir], buildContext('/nowhere'));

    for (const observation of ['O01', 'O02']) appendRecord(runDir, buildRuling({ observation }), NOW);
    sealRun(runDir, NOW, NO_TEXTS);

    expect(readChainStatus(runDir).findings.map(({ finding, status }) => [finding, status])).toEqual([
      ['M01', 'open'],
      ['M02', 'open'],
    ]);
  });

  it('refuses a run begun under brief 15 that neither records nor is given a brief, and writes nothing', () => {
    const runDir = buildRun({ reports: REPORTS });

    const result = runCli(
      ['merge', '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: false, error: 'missing-brief', path: null });
    expect(existsSync(path.join(runDir, 'merged.json'))).toBe(false);
  });

  it('reads the lens files beside the brief that the run record records', () => {
    const runDir = buildRun({ reports: REPORTS });
    recordBrief(runDir);

    const result = runCli(
      ['merge', '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: true });
  });

  it('writes nothing when the records refuse the observations', () => {
    const runDir = buildRun({ reports: REPORTS });
    rmSync(path.join(runDir, RECORDS_FILE));

    const result = runCli([...JOINED_MERGE, '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({ ok: false });
    expect(existsSync(path.join(runDir, 'merged.json'))).toBe(false);
    expect(readRunRecord(runDir).merge).toBeUndefined();
  });

  it('records nothing, and needs no --brief, in a run begun under brief 14', () => {
    const runDir = buildRun({ reports: REPORTS });
    rmSync(path.join(runDir, RECORDS_FILE));
    updateRunRecord(runDir, (record) => ({ ...record, briefVersion: 14 }));

    const result = runCli(
      ['merge', '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: true, observations: 0 });
    expect(existsSync(path.join(runDir, RECORDS_FILE))).toBe(false);
  });
});

// region | Helpers

/** Builds a run of the purpose in which `lib/b.ts`, one of two files, is unread. */
function buildUnreadRun(purpose: Purpose): string {
  return buildRun({
    purpose,
    files: { 'app/a.ts': 'export {};\n', 'lib/b.ts': 'export {};\n' },
    reports: { top10: buildLensReport({ filesRead: ['app/a.ts'] }) },
  });
}

/** Builds a saved semgrep result with a disposition. */
function buildResult(id: string, disposition: ScanResult['disposition']): ScanResult {
  return {
    id,
    tool: 'semgrep',
    rule: 'rule',
    file: 'app/server.ts',
    startLine: 1,
    endLine: 1,
    commit: null,
    reference: null,
    severity: null,
    detail: null,
    disposition,
    reason: disposition === 'lead' ? null : 'set earlier',
  };
}

// endregion | Helpers

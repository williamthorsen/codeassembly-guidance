import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readChainStatus } from '../chain-status.ts';
import { runCli } from '../cli.ts';
import { readResults } from '../dispose.ts';
import { readLensEntries } from '../lens-entries.ts';
import { MergedFileSchema } from '../merge-schemas.ts';
import { appendRecord } from '../records.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import { sealRun } from '../records-seal.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import type { Purpose, ScanResult } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  buildClosure,
  buildFinding,
  buildFlow,
  buildLensReport,
  SUPPLEMENTARY_LENS,
} from '../test-utils/build-lens-report.ts';
import { buildRecordChain } from '../test-utils/build-record-chain.ts';
import { buildObservation, buildRuling } from '../test-utils/build-records.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

/** An access-control flaw reported by the Top 10 lens and, at an overlapping range, by the supplementary lens. */
const REPORTS = {
  supplementary: buildLensReport({
    lens: SUPPLEMENTARY_LENS,
    findings: [buildFinding({ id: 'F01', entry: 'S03', startLine: 11, endLine: 14, likelihood: 3, impact: 3 })],
  }),
  top10: buildLensReport({
    findings: [
      buildFinding({ id: 'F01', condition: 'when the victim is an admin', confidence: 'medium' }),
      buildFinding({ id: 'F02', entry: 'A05', file: 'app/db.ts', startLine: 3, endLine: null }),
    ],
    notTraced: [
      {
        file: 'app/queue.ts',
        line: 8,
        description: 'The job leaves the process.',
        findings: ['F01'],
        closableByRead: true,
        closingFiles: ['app/worker.ts'],
      },
    ],
  }),
};

/** A Top 10 finding that depends on a closable flow, a non-closable flow, a second closable flow, and a closure. */
const CLOSURE_REPORTS = {
  top10: buildLensReport({
    findings: [buildFinding({ id: 'F01', condition: 'when the consumer skips the check' })],
    notTraced: [
      buildFlow({ findings: ['F01'] }),
      buildFlow({ closableByRead: false, closingFiles: [] }),
      buildFlow({ description: 'The mail leaves the process.', closingFiles: ['lib/b.ts'] }),
    ],
  }),
  'trace-top10': buildLensReport({
    closures: [
      buildClosure({
        flow: 'top10#1',
        outcome: 'The consumer checks the owner.',
        findings: [{ finding: 'top10/F01', likelihood: 1, impact: 3, condition: null }],
      }),
    ],
  }),
};

/** The flags of a merge that reads the library's lens files and joins the two reports of the access-control flaw. */
const JOINED_MERGE = ['merge', '--brief', BRIEF_FILE, '--join', 'top10/F01,supplementary/F01'];

const NOW = new Date('2026-12-19T10:00:00.000Z');

/** The seal's options in a run begun before finding texts. */
const NO_TEXTS = { requireTexts: false };

/** The files that the closure reports' flows name. */
const CLOSURE_FILES = { 'app/queue.ts': 'export {};\n', 'lib/b.ts': 'export {};\n' };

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

describe('merge in a retest', () => {
  it("numbers the items after the chain's highest finding or observation", () => {
    const runDir = buildRetestRun();

    const result = runCli(
      ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--keep-apart', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: true });
    expect(readMerged(runDir).items.map(({ id }) => id)).toEqual(['M08', 'M09', 'M10']);
    const observations = readRunRecords(runDir).filter((record) => record.type === 'observation');
    expect(observations.map(({ observation }) => observation)).toEqual(['O08', 'O09', 'O10']);
  });

  it('keeps every location of a join across files, primary first, in the item and its observation', () => {
    const runDir = buildRun({ reports: REPORTS });

    runCli(
      ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01,top10/F02'],
      buildContext('/nowhere'),
    );

    const expected = [
      { file: 'app/server.ts', startLine: 10, endLine: 12, sources: ['top10/F01'] },
      { file: 'app/db.ts', startLine: 3, endLine: null, sources: ['top10/F02'] },
      { file: 'app/server.ts', startLine: 11, endLine: 14, sources: ['supplementary/F01'] },
    ];
    const [item] = readMerged(runDir).items;
    expect(item).toMatchObject({ file: 'app/server.ts', startLine: 10, locations: expected });
    const observation = readRunRecords(runDir).find((record) => record.type === 'observation');
    expect(observation).toMatchObject({ file: 'app/server.ts', startLine: 10, locations: expected });
  });

  it('collects the sources at one place into one location', () => {
    const reports = {
      top10: buildLensReport({
        findings: [buildFinding({ id: 'F01' }), buildFinding({ id: 'F02', entry: 'A05' })],
      }),
    };
    const runDir = buildRun({ reports });

    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--join', 'top10/F01,top10/F02'], buildContext('/'));

    expect(readMerged(runDir).items[0]?.locations).toEqual([
      { file: 'app/server.ts', startLine: 10, endLine: 12, sources: ['top10/F01', 'top10/F02'] },
    ]);
  });

  it('numbers the items of a first review from M01', () => {
    const runDir = buildRun({ reports: REPORTS });

    runCli(
      ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--keep-apart', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(readMerged(runDir).items.map(({ id }) => id)).toEqual(['M01', 'M02', 'M03']);
  });
});

describe('merge with trace closures', () => {
  it('drops a closed flow, scores its finding by the restated score, and records the closure on the item', () => {
    const runDir = buildRun({ reports: CLOSURE_REPORTS });

    expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: true,
      counts: { items: 1, untracedFlows: 2, closedFlows: 1 },
    });

    const merged = readMerged(runDir);
    expect(merged.untraced.map(({ id, closableByRead }) => ({ id, closableByRead }))).toEqual([
      { id: 'U01', closableByRead: false },
      { id: 'U02', closableByRead: true },
    ]);
    expect(merged.items[0]).toMatchObject({
      sources: ['top10/F01'],
      severities: [{ likelihood: 1, impact: 3, condition: null, sources: ['top10/F01'] }],
      closedFlows: [
        {
          flow: 'top10#1',
          report: 'trace-top10',
          outcome: 'The consumer checks the owner.',
          from: [{ finding: 'top10/F01', likelihood: 2, impact: 3, condition: 'when the consumer skips the check' }],
        },
      ],
    });
  });

  it('carries a flow that the read did not close, with the closure', () => {
    const runDir = buildRun({
      reports: {
        top10: CLOSURE_REPORTS.top10,
        'trace-top10': buildLensReport({
          closures: [{ flow: 'top10#1', closed: false, outcome: 'The consumer is generated.', findings: [] }],
        }),
      },
    });

    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

    const merged = readMerged(runDir);
    expect(merged.untraced[0]).toMatchObject({
      report: 'top10',
      closure: { report: 'trace-top10', outcome: 'The consumer is generated.' },
    });
    expect(merged.items[0]?.closedFlows).toBeUndefined();
  });

  it('records a closed flow on its dependent item when the closure restates no finding', () => {
    const runDir = buildRun({
      reports: {
        top10: CLOSURE_REPORTS.top10,
        'trace-top10': buildLensReport({
          closures: [buildClosure({ flow: 'top10#1', outcome: 'The condition holds.', findings: [] })],
        }),
      },
    });

    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

    expect(readMerged(runDir).items[0]).toMatchObject({
      severities: [{ likelihood: 2, impact: 3, condition: 'when the consumer skips the check' }],
      closedFlows: [{ flow: 'top10#1', report: 'trace-top10', outcome: 'The condition holds.', from: [] }],
    });
  });

  it('keeps each restated score when two closures restate one finding differently', () => {
    const top10 = buildLensReport({
      findings: [buildFinding({ id: 'F01' })],
      notTraced: [buildFlow({ findings: ['F01'] }), buildFlow({ findings: ['F01'], closingFiles: ['lib/b.ts'] })],
    });
    const restate = (flow: string, likelihood: 1 | 3) =>
      buildClosure({ flow, findings: [{ finding: 'top10/F01', likelihood, impact: 3, condition: null }] });
    const runDir = buildRun({
      reports: { top10, x: buildLensReport({ closures: [restate('top10#1', 1), restate('top10#2', 3)] }) },
    });

    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

    expect(readMerged(runDir).items[0]?.severities.map(({ severity }) => severity)).toEqual(['medium', 'critical']);
  });

  it.each([
    ['a flow that no report has', [buildClosure({ flow: 'top10#9', findings: [] })]],
    ['a flow that a read cannot close', [buildClosure({ flow: 'top10#2', findings: [] })]],
    [
      'a finding that the flow does not name',
      [
        buildClosure({
          flow: 'top10#1',
          findings: [{ finding: 'top10/F02', likelihood: 1, impact: 1, condition: null }],
        }),
      ],
    ],
  ])('refuses a closure of %s', (_label, closures) => {
    const runDir = buildRun({ reports: { top10: CLOSURE_REPORTS.top10, x: buildLensReport({ closures }) } });

    expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('refuses a flow that two reports close', () => {
    const closure = buildClosure({ flow: 'top10#1', findings: [] });
    const runDir = buildRun({
      reports: {
        top10: CLOSURE_REPORTS.top10,
        x: buildLensReport({ closures: [closure] }),
        y: buildLensReport({ closures: [closure] }),
      },
    });

    expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('refuses a recorded group without its closing report until --skip-trace names it', () => {
    const top10 = { ...CLOSURE_REPORTS.top10, filesRead: Object.keys(CLOSURE_FILES) };
    const runDir = buildRun({ files: CLOSURE_FILES, reports: { top10 } });
    runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'));

    expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'missing-trace-closure',
      groups: [
        { name: 'owasp-top-10-01', output: 'lenses/trace-owasp-top-10-01.json' },
        { name: 'owasp-top-10-02', output: 'lenses/trace-owasp-top-10-02.json' },
      ],
    });
    expect(
      runCli(
        ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--skip-trace', 'owasp-top-10-09'],
        buildContext('/nowhere'),
      ),
    ).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(
      runCli(
        [
          'merge',
          '--brief',
          BRIEF_FILE,
          '--run-dir',
          runDir,
          '--skip-trace',
          'owasp-top-10-01',
          '--skip-trace',
          'owasp-top-10-02',
        ],
        buildContext('/nowhere'),
      ),
    ).toMatchObject({ ok: true, counts: { untracedFlows: 3 } });
  });
});

describe('the observations that merge records', () => {
  it("records one observation per item, with its label source's entry, attack path, fix, and references", () => {
    const runDir = buildRun({ reports: REPORTS });

    runCli([...JOINED_MERGE, '--run-dir', runDir], buildContext('/nowhere'));

    const top10 = readLensEntries(path.join(path.dirname(BRIEF_FILE), 'lenses/owasp-top-10.md'));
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
      references: [...top10.sources, ...(top10.entries.get('A01')?.cwes ?? [])],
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

  it('refuses a run begun under brief 15 without --brief, and writes nothing', () => {
    const runDir = buildRun({ reports: REPORTS });

    const result = runCli(
      ['merge', '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01'],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(existsSync(path.join(runDir, 'merged.json'))).toBe(false);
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

/** Builds a retest of `REPORTS` whose sealed predecessor minted findings up to M07. */
function buildRetestRun(): string {
  const [predecessor] = buildRecordChain(makeScratchDir('security-chain-'), [
    {
      records: [buildObservation({ observation: 'O07' })],
      minted: [{ finding: 'M07', observation: 'O07' }],
    },
  ]);
  if (predecessor === undefined) throw new Error('the chain fixture has no run');
  return buildRun({ reports: REPORTS, predecessor });
}

/** Reads and validates the run directory's `merged.json`. */
function readMerged(runDir: string): ReturnType<typeof MergedFileSchema.parse> {
  return MergedFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'merged.json'), 'utf8')));
}

// endregion | Helpers

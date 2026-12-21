import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecords } from '../records-file.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildClosure, buildFinding, buildFlow, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildRecordChain } from '../test-utils/build-record-chain.ts';
import { buildObservation } from '../test-utils/build-records.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';
import { REPORTS } from '../test-utils/merge-reports.ts';
import { readMerged } from '../test-utils/read-run-file.ts';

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

/** The files that the closure reports' flows name. */
const CLOSURE_FILES = { 'app/queue.ts': 'export {};\n', 'lib/b.ts': 'export {};\n' };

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

// region | Helpers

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

// endregion | Helpers

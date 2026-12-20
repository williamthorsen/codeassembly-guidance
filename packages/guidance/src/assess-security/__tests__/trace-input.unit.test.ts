import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import { readInput } from '../read-input.ts';
import { readRunRecord } from '../run-record.ts';
import { TraceInputSchema } from '../run-record-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildFlow, buildLensReport, SUPPLEMENTARY_LENS } from '../test-utils/build-lens-report.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const FILES = {
  'app/queue.ts': 'export {};\n',
  'app/server.ts': 'export {};\n',
  'app/worker.ts': 'export {};\n',
  'lib/mailer.ts': 'export {};\n',
};

/**
 * Two Top 10 flows joined through `app/worker.ts`, a third on its own file, a non-closable flow, a closable flow
 * without closing files, and a supplementary flow on a file that a Top 10 flow also names.
 */
const REPORTS = {
  'owasp-top-10-01': buildLensReport({
    findings: [buildFinding({ id: 'F01' }), buildFinding({ id: 'F02', startLine: 30, endLine: null })],
    notTraced: [
      buildFlow({ findings: ['F01'], closingFiles: ['app/queue.ts', 'app/worker.ts'] }),
      buildFlow({ closableByRead: false, closingFiles: [] }),
      buildFlow({ findings: ['F02'], closingFiles: ['app/worker.ts'] }),
      buildFlow({ closingFiles: ['lib/mailer.ts'] }),
      buildFlow({ closingFiles: [] }),
    ],
  }),
  'supplementary-01': buildLensReport({
    lens: SUPPLEMENTARY_LENS,
    notTraced: [buildFlow({ closingFiles: ['app/queue.ts'] })],
  }),
};

describe('trace-input', () => {
  it('groups closable flows by lens and connected closing files, and writes each group', () => {
    const runDir = buildRun({ files: FILES, reports: REPORTS });

    const result = runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: true,
      groups: [
        { name: 'owasp-top-10-01', flows: ['owasp-top-10-01#1', 'owasp-top-10-01#3'], counts: { files: 2 } },
        { name: 'owasp-top-10-02', flows: ['owasp-top-10-01#4'], counts: { files: 1 } },
        { name: 'supplementary-01', flows: ['supplementary-01#1'], counts: { files: 1 } },
      ],
      ungrouped: ['owasp-top-10-01#5'],
    });
    expect(readFileSync(path.join(runDir, 'batches/trace-owasp-top-10-01.txt'), 'utf8')).toBe(
      'app/queue.ts\napp/worker.ts\n',
    );
    const input = readInput(path.join(runDir, 'trace/owasp-top-10-01.json'), TraceInputSchema);
    expect(input.flows.map(({ flow, findings }) => ({ flow, findings }))).toEqual([
      { flow: 'owasp-top-10-01#1', findings: ['owasp-top-10-01/F01'] },
      { flow: 'owasp-top-10-01#3', findings: ['owasp-top-10-01/F02'] },
    ]);
    expect(readRunRecord(runDir).traceInput?.groups[0]).toMatchObject({
      input: 'trace/owasp-top-10-01.json',
      batch: 'batches/trace-owasp-top-10-01.txt',
      output: 'lenses/trace-owasp-top-10-01.json',
    });
  });

  it('keeps apart reports of one lens whose category limits differ', () => {
    const flow = buildFlow({ closingFiles: ['app/queue.ts'] });
    const runDir = buildRun({
      files: FILES,
      reports: {
        a: buildLensReport({ categories: ['A01'], notTraced: [flow] }),
        b: buildLensReport({ categories: ['A05'], notTraced: [flow] }),
      },
    });

    const result = runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: true,
      groups: [
        { name: 'owasp-top-10-01', flows: ['a#1'] },
        { name: 'owasp-top-10-02', flows: ['b#1'] },
      ],
    });
  });

  it('journals the groups', () => {
    const runDir = buildRun({ files: FILES, reports: REPORTS });

    runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'));

    expect(readJournal(runDir).filter(({ type }) => type === 'traces-batched')).toMatchObject([
      { data: { counts: { groups: 3, flows: 4, ungroupedFlows: 1 } } },
    ]);
  });

  it('refuses a closing file outside the export', () => {
    const runDir = buildRun({
      files: FILES,
      reports: { a: buildLensReport({ notTraced: [buildFlow({ closingFiles: ['vendor/x.ts'] })] }) },
    });

    expect(runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('refuses a second run', () => {
    const runDir = buildRun({ files: FILES, reports: REPORTS });
    runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'));

    expect(runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });

  it('refuses a run that has merged', () => {
    const runDir = buildRun({ files: FILES, reports: { a: buildLensReport({ filesRead: Object.keys(FILES) }) } });
    expect(runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: true,
    });

    expect(runCli(['trace-input', '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

describe('refuter-input', () => {
  it('writes and prints only the label, severities, location, and flaw of each merged item', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport({ findings: [buildFinding()] }) } });
    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));

    const result = runCli(['refuter-input', '--run-dir', runDir], buildContext('/nowhere'));

    const items = [
      {
        id: 'M01',
        label: 'OWASP Top 10:2025 A01',
        severities: [{ severity: 'high', likelihood: 2, impact: 3, condition: null }],
        file: 'app/server.ts',
        startLine: 10,
        endLine: 12,
        locations: [{ file: 'app/server.ts', startLine: 10, endLine: 12 }],
        flaw: 'The handler returns any account without checking its owner.',
      },
    ];
    expect(result).toEqual({ ok: true, output: 'refuter-input.json', items });
    expect(JSON.parse(readFileSync(path.join(runDir, 'refuter-input.json'), 'utf8'))).toEqual(items);
    expect(readRunRecord(runDir).refuterInput).toEqual({ output: 'refuter-input.json' });
  });

  it('lists every location of a joined item, without the lens findings that report each', () => {
    const findings = [buildFinding(), buildFinding({ id: 'F02', file: 'app/db.ts', startLine: 3, endLine: null })];
    const runDir = buildRun({ reports: { top10: buildLensReport({ findings }) } });
    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--join', 'top10/F01,top10/F02'], buildContext('/'));

    runCli(['refuter-input', '--run-dir', runDir], buildContext('/nowhere'));

    const written: unknown = JSON.parse(readFileSync(path.join(runDir, 'refuter-input.json'), 'utf8'));
    expect(written).toMatchObject([
      {
        locations: [
          { file: 'app/server.ts', startLine: 10, endLine: 12 },
          { file: 'app/db.ts', startLine: 3, endLine: null },
        ],
      },
    ]);
  });

  it('reports missing-merge before a merge, and refuses a second run', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport() } });

    expect(runCli(['refuter-input', '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'missing-merge',
    });
    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));
    runCli(['refuter-input', '--run-dir', runDir], buildContext('/nowhere'));
    expect(runCli(['refuter-input', '--run-dir', runDir], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

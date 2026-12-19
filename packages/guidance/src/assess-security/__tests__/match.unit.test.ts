import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildMatchRetest } from '../test-utils/build-match-retest.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

describe('match-input', () => {
  it("lists every chain finding with its evidence and whether its file is exported, and the run's items", () => {
    const runDir = buildMatchRetest();

    const result = run('match-input', runDir);

    expect(result).toMatchObject({ ok: true, output: 'match-input.json' });
    const input: unknown = JSON.parse(readFileSync(path.join(runDir, 'match-input.json'), 'utf8'));
    expect(input).toMatchObject({
      commit: 'a'.repeat(40),
      items: [
        { id: 'M05', file: 'app/db.ts', startLine: 3, attackPath: expect.any(String), fix: expect.any(String) },
        { id: 'M06', file: 'app/server.ts', startLine: 10 },
      ],
      findings: [
        { finding: 'M01', status: 'fixed', severity: null, inExport: true, evidence: { observation: 'O05' } },
        { finding: 'M02', status: 'not-retested', inExport: true, evidence: { observation: 'O02', file: 'app/db.ts' } },
        { finding: 'M03', status: 'not-retested', inExport: false, evidence: { file: 'app/gone.ts' } },
        { finding: 'M04', status: 'duplicate-of', duplicateOf: 'M02' },
      ],
    });
    expect(readRunRecord(runDir).matchInput).toEqual({ output: 'match-input.json' });
  });

  it('is refused before the merge, so that a lens never reads the earlier findings', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport() } });

    expect(run('match-input', runDir)).toMatchObject({ ok: false, error: 'missing-merge' });
  });

  it('is refused in a run that follows no predecessor', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport({ findings: [buildFinding()] }) } });
    run('merge', runDir, '--brief', BRIEF_FILE);

    expect(run('match-input', runDir)).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Runs a helper command against the run directory. */
function run(command: string, runDir: string, ...flags: string[]): ReturnType<typeof runCli> {
  return runCli([command, '--run-dir', runDir, ...flags], buildContext('/nowhere'));
}

// endregion | Helpers

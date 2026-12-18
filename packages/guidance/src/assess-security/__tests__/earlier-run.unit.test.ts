import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import type { ResolvedDisposition, ScoredSeverity } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';

const CONTEXT = buildContext('/nowhere');

describe('earlier-run', () => {
  it("records the earlier run's final findings and its last item number", () => {
    const earlierDir = buildReportedRun();
    const runDir = makeScratchDir('security-retest-');

    const result = runCli(['earlier-run', '--run-dir', runDir, '--earlier', earlierDir], CONTEXT);

    const expected = { runDir: earlierDir, findings: ['M01', 'M03'], lastNumber: 3 };
    expect(result).toEqual({ ok: true, ...expected });
    expect(readRunRecord(runDir).earlierRun).toEqual(expected);
  });

  it('replaces the section on a second call', () => {
    const runDir = makeScratchDir('security-retest-');
    runCli(['earlier-run', '--run-dir', runDir, '--earlier', buildReportedRun()], CONTEXT);
    const secondDir = buildReportedRun();

    runCli(['earlier-run', '--run-dir', runDir, '--earlier', secondDir], CONTEXT);

    expect(readRunRecord(runDir).earlierRun?.runDir).toBe(secondDir);
  });

  it('reports unfinished-earlier-run for an earlier run without a report', () => {
    const runDir = makeScratchDir('security-retest-');

    expect(runCli(['earlier-run', '--run-dir', runDir, '--earlier', buildReviewedRun()], CONTEXT)).toMatchObject({
      ok: false,
      error: 'unfinished-earlier-run',
    });
    expect(readRunRecord(runDir).earlierRun).toBeUndefined();
  });

  it.each([
    ['a missing --earlier', () => ['--run-dir', makeScratchDir('security-retest-')]],
    [
      'a directory without a run record',
      () => ['--run-dir', makeScratchDir('security-retest-'), '--earlier', makeScratchDir('security-empty-')],
    ],
    [
      'the run itself',
      () => {
        const runDir = buildReportedRun();
        return ['--run-dir', runDir, '--earlier', runDir];
      },
    ],
    ['a run that has merged', () => ['--run-dir', buildReviewedRun(), '--earlier', buildReportedRun()]],
  ])('reports invalid-args for %s', (_label, buildFlags) => {
    expect(runCli(['earlier-run', ...buildFlags()], CONTEXT)).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Writes `buildReviewedRun`'s run with a report section that confirms M01, rejects M02, and changes M03. */
function buildReportedRun(): string {
  const runDir = buildReviewedRun();
  const severity: ScoredSeverity = { likelihood: 2, impact: 2, severity: 'medium', condition: null };
  const dispositions: ResolvedDisposition[] = [
    buildDisposition({ row: 'M01', disposition: 'confirmed', severity }),
    buildDisposition({ row: 'M02', disposition: 'rejected', severity: null }),
    buildDisposition({ row: 'M03', disposition: 'changed', severity }),
    buildDisposition({ row: 'U01', type: 'untraced-flow', disposition: 'confirmed', severity: null }),
  ];
  updateRunRecord(runDir, (current) => ({ ...current, report: { output: 'report.md', dispositions } }));
  return runDir;
}

/** Builds a resolved disposition of a finding row. */
function buildDisposition(overrides: Partial<ResolvedDisposition>): ResolvedDisposition {
  return {
    row: 'M01',
    type: 'finding',
    disposition: 'confirmed',
    severity: null,
    reason: 'Reviewed.',
    reviewer: 'Ada',
    acceptedRecommendation: null,
    ...overrides,
  };
}

// endregion | Helpers

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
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

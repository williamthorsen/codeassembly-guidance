import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { EarlierFindingsFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const CONTEXT = buildContext('/nowhere');

describe('earlier-run', () => {
  it("records the earlier run's final findings and its last item number", () => {
    const earlierDir = buildReportedRun();
    const runDir = makeScratchDir('security-retest-');

    const result = earlierRun(runDir, earlierDir);

    const expected = {
      runDir: earlierDir,
      findings: ['M01', 'M03'],
      lastNumber: 3,
      findingsFile: 'earlier-findings.json',
    };
    expect(result).toEqual({ ok: true, ...expected });
    expect(readRunRecord(runDir).earlierRun).toEqual(expected);
  });

  it('saves each final finding with its final severity, category, and distinct fixes', () => {
    const earlierDir = buildReportedRun();
    const runDir = makeScratchDir('security-retest-');

    earlierRun(runDir, earlierDir);

    const saved = EarlierFindingsFileSchema.parse(
      JSON.parse(readFileSync(path.join(runDir, 'earlier-findings.json'), 'utf8')),
    );
    expect(saved.commit).toBe(readRunRecord(earlierDir).export?.commit);
    expect(saved.findings.map(({ id }) => id)).toEqual(['M01', 'M03']);
    const [first] = saved.findings;
    expect(first).toMatchObject({ file: 'app/auth/session.ts', severity: 'medium', likelihood: 2, impact: 2 });
    expect(first?.entryName).not.toBe('');
    // M03 joins two lens findings that propose the same fix.
    expect(saved.findings[1]?.fixes).toHaveLength(1);
  });

  it('replaces the section on a second call', () => {
    const runDir = makeScratchDir('security-retest-');
    earlierRun(runDir, buildReportedRun());
    const secondDir = buildReportedRun();

    earlierRun(runDir, secondDir);

    expect(readRunRecord(runDir).earlierRun?.runDir).toBe(secondDir);
  });

  it('reports unfinished-earlier-run for an earlier run without a report', () => {
    const runDir = makeScratchDir('security-retest-');

    expect(earlierRun(runDir, buildReviewedRun())).toMatchObject({
      ok: false,
      error: 'unfinished-earlier-run',
    });
    expect(readRunRecord(runDir).earlierRun).toBeUndefined();
  });

  it.each([
    ['a missing --earlier', () => ['--run-dir', makeScratchDir('security-retest-'), '--brief', BRIEF_FILE]],
    ['a missing --brief', () => ['--run-dir', makeScratchDir('security-retest-'), '--earlier', buildReportedRun()]],
    [
      'a directory without a run record',
      () => [
        '--run-dir',
        makeScratchDir('security-retest-'),
        '--earlier',
        makeScratchDir('security-empty-'),
        '--brief',
        BRIEF_FILE,
      ],
    ],
    [
      'the run itself',
      () => {
        const runDir = buildReportedRun();
        return ['--run-dir', runDir, '--earlier', runDir, '--brief', BRIEF_FILE];
      },
    ],
    [
      'a run that has merged',
      () => ['--run-dir', buildReviewedRun(), '--earlier', buildReportedRun(), '--brief', BRIEF_FILE],
    ],
  ])('reports invalid-args for %s', (_label, buildFlags) => {
    expect(runCli(['earlier-run', ...buildFlags()], CONTEXT)).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Runs `earlier-run` with the library's brief. */
function earlierRun(runDir: string, earlierDir: string): ReturnType<typeof runCli> {
  return runCli(['earlier-run', '--run-dir', runDir, '--earlier', earlierDir, '--brief', BRIEF_FILE], CONTEXT);
}

// endregion | Helpers

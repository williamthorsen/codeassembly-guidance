import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const CONTEXT = buildContext('/nowhere');
const RISK_BASED = ['--depth', 'risk-based', '--reason', 'The agreement asks for a best-effort review.'];
const REVIEWER = ['--reviewer', 'Ada'];

describe('reading-depth', () => {
  it('records the depth, the reason, and the reviewer, and prints the coverage', () => {
    const runDir = buildUnreadRun();
    runCli(['coverage', '--run-dir', runDir], CONTEXT);

    const result = runCli(['reading-depth', '--run-dir', runDir, ...RISK_BASED, ...REVIEWER], CONTEXT);

    expect(result).toEqual({
      ok: true,
      purpose: 'review',
      depth: 'risk-based',
      reason: 'The agreement asks for a best-effort review.',
      reviewer: 'Ada',
      coverage: { complete: false, counts: { unreadFiles: 1 } },
    });
    expect(readRunRecord(runDir).readingDepth).toEqual({
      depth: 'risk-based',
      reason: 'The agreement asks for a best-effort review.',
      reviewer: 'Ada',
    });
    expect(runCli(['coverage', '--run-dir', runDir], CONTEXT)).toMatchObject({ readingDepth: 'risk-based' });
  });

  it('replaces the section, and prints null coverage before `coverage` runs', () => {
    const runDir = buildUnreadRun();
    runCli(['reading-depth', '--run-dir', runDir, ...RISK_BASED, ...REVIEWER], CONTEXT);

    const result = runCli(
      ['reading-depth', '--run-dir', runDir, '--depth', 'full', '--reason', 'Recorded by mistake.', ...REVIEWER],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: true, depth: 'full', coverage: null });
    expect(readRunRecord(runDir).readingDepth).toEqual({
      depth: 'full',
      reason: 'Recorded by mistake.',
      reviewer: 'Ada',
    });
  });

  it.each([
    ['a depth that it does not know', ['--depth', 'partial', '--reason', 'x', ...REVIEWER]],
    ['a missing reason', ['--depth', 'risk-based', ...REVIEWER]],
    ['a missing reviewer', RISK_BASED],
  ])('reports invalid-args for %s', (_label, flags) => {
    const runDir = buildUnreadRun();

    expect(runCli(['reading-depth', '--run-dir', runDir, ...flags], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(readRunRecord(runDir).readingDepth).toBeUndefined();
  });

  it('reports missing-export for a run without an export', () => {
    const runDir = makeScratchDir('security-depth-');

    expect(runCli(['reading-depth', '--run-dir', runDir, ...RISK_BASED, ...REVIEWER], CONTEXT)).toMatchObject({
      ok: false,
      error: 'missing-export',
    });
  });

  it('refuses a run that has merged', () => {
    const runDir = buildUnreadRun();
    runCli(['reading-depth', '--run-dir', runDir, ...RISK_BASED, ...REVIEWER], CONTEXT);
    runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], CONTEXT);

    expect(
      runCli(['reading-depth', '--run-dir', runDir, '--depth', 'full', '--reason', 'x', ...REVIEWER], CONTEXT),
    ).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(readRunRecord(runDir).readingDepth?.depth).toBe('risk-based');
  });
});

// region | Helpers

/** Builds a review run in which one of two files is unread. */
function buildUnreadRun(): string {
  return buildRun({
    purpose: 'review',
    files: { 'app/a.ts': 'export {};\n', 'lib/b.ts': 'export {};\n' },
    reports: { top10: buildLensReport({ filesRead: ['app/a.ts'] }) },
  });
}

// endregion | Helpers

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
import { buildRetestRun } from '../test-utils/build-retest-run.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';

const CONTEXT = buildContext('/nowhere');

/** A disposition of every row of the retest queue except its earlier finding, M01. */
const CURRENT_DISPOSITIONS = [
  { row: 'M03', disposition: 'changed', likelihood: 3, impact: 3, condition: null, reason: 'Any user.' },
  { row: 'M04', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
  { row: 'M05', disposition: 'rejected', reason: 'The refuter is right.' },
  { row: 'semgrep-01', disposition: 'confirmed', reason: 'A constant.' },
  { row: 'U01', disposition: 'confirmed', reason: 'The queue is out of scope.' },
  { row: 'G01', disposition: 'confirmed', reason: 'Build scripts do not ship.' },
];

describe('report in a retest', () => {
  it('refuses while the earlier finding lacks a disposition', () => {
    const runDir = queueRetest();
    writeDispositions(runDir, CURRENT_DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'undisposed-items', rows: ['M01'] });
  });

  it('refuses `changed` on the earlier finding', () => {
    const runDir = queueRetest();
    const changed = { row: 'M01', disposition: 'changed', likelihood: 1, impact: 1, condition: null, reason: 'x' };
    writeDispositions(runDir, [...CURRENT_DISPOSITIONS, changed]);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
  });

  it('lists the rechecked earlier finding with its category, earlier severity, and disposition, from the saved copy alone', () => {
    const runDir = queueRetest();
    const fixed = { row: 'M01', disposition: 'confirmed', reason: 'The cookie now sets Secure.' };
    writeDispositions(runDir, [...CURRENT_DISPOSITIONS, fixed]);
    const earlierDir = readRunRecord(runDir).earlierRun?.runDir;
    if (earlierDir === undefined) throw new Error('the retest records no earlier run');
    rmSync(earlierDir, { recursive: true, force: true });

    expect(report(runDir)).toMatchObject({ ok: true });
    const content = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    const section = content.slice(content.indexOf('**Earlier findings, as rechecked**'));
    expect(section).toMatch(
      /\| M01 \| .+ at app\/auth\/session\.ts:\d+(?:-\d+)?, earlier severity medium \| confirmed \|/,
    );
    expect(section).toContain('The cookie now sets Secure.');
  });
});

// region | Helpers

/** Builds a retest of a reported run, with its queue and its report notes. */
function queueRetest(): string {
  const runDir = buildRetestRun(buildReportedRun());
  writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(buildReportNotes()));
  const flags = ['--sensitive', 'app/auth', '--unread-reason', 'scripts=Out of time.'];
  const result = runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT);
  if (!result.ok) throw new Error(`queue failed: ${result.message}`);
  return runDir;
}

/** Runs `report` with the default template and the library's brief. */
function report(runDir: string): ReturnType<typeof runCli> {
  const flags = ['--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE];
  return runCli(['report', '--run-dir', runDir, ...flags], CONTEXT);
}

/** Writes `dispositions.json` with the entries, by the reviewer Ada. */
function writeDispositions(runDir: string, items: ReadonlyArray<Record<string, unknown>>): void {
  writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items }));
}

// endregion | Helpers

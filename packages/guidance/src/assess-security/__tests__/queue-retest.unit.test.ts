import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { EarlierFindingsFileSchema, QueueFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { writeRecommendations } from '../test-utils/build-recommended-run.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
import { buildRetestRun } from '../test-utils/build-retest-run.ts';

const CONTEXT = buildContext('/nowhere');
const REHEARSAL_FLAGS = ['--sensitive', 'app/auth/', '--unread-reason', 'scripts=Build scripts were out of time.'];

describe('queue in a retest', () => {
  it('queues each earlier final finding that the merge did not carry, after the finding rows, from the saved copy alone', () => {
    const earlierDir = buildReportedRun();
    const runDir = buildRetestRun(earlierDir);
    const earlierCommit = readRunRecord(earlierDir).export?.commit;
    rmSync(earlierDir, { recursive: true, force: true });

    const result = runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: true, counts: { rowsByType: { finding: 3, 'earlier-finding': 1 } } });
    const queue = readQueue(runDir);
    expect(queue.rows.map(({ type }) => type).slice(0, 5)).toEqual([
      'finding',
      'finding',
      'finding',
      'earlier-finding',
      'dismissed-lead',
    ]);
    expect(queue.rows.find((row) => row.type === 'earlier-finding')).toMatchObject({
      id: 'M01',
      finding: { id: 'M01', file: 'app/auth/session.ts' },
      earlierCommit,
      inExport: true,
      recommendation: null,
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain('## Earlier findings to recheck');
    expect(markdown.indexOf('### M01: ')).toBeGreaterThan(markdown.indexOf('## Earlier findings to recheck'));
  });

  it("marks an earlier finding whose file the retest's export lacks", () => {
    const runDir = buildRetestRun(buildReportedRun());
    const file = path.join(runDir, 'earlier-findings.json');
    const saved = EarlierFindingsFileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    const findings = saved.findings.map((finding) => ({ ...finding, file: 'app/removed.ts' }));
    writeFileSync(file, JSON.stringify({ ...saved, findings }));

    runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    expect(readQueue(runDir).rows.find((row) => row.type === 'earlier-finding')).toMatchObject({ inExport: false });
  });

  it('refuses a recommendation for an earlier finding', () => {
    const runDir = buildRetestRun(buildReportedRun());
    writeRecommendations(runDir, [{ row: 'M01', disposition: 'confirmed', reason: 'Fixed.' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it('reports missing-earlier-findings for an earlier run recorded without its saved findings', () => {
    const runDir = buildRetestRun(buildReportedRun());
    updateRunRecord(runDir, (record) => {
      if (record.earlierRun === undefined) throw new Error('the retest has no earlier run');
      const { findingsFile: _findingsFile, ...earlierRun } = record.earlierRun;
      return { ...record, earlierRun };
    });

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'missing-earlier-findings',
    });
  });
});

// region | Helpers

/** Reads and validates the run directory's `queue.json`. */
function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers

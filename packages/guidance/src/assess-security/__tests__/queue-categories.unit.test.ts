import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { LensReportSchema } from '../input-schemas.ts';
import { MergedFileSchema } from '../merge-schemas.ts';
import { type QueueFile, QueueFileSchema } from '../queue-schemas.ts';
import {
  ADDED_FINDING,
  ADDING_REVIEWER,
  buildAddedRefutation,
  runAdd,
  runQueue,
} from '../test-utils/build-added-run.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildQueuedRetest, CARRIED_M02, CARRYING_MATCH, requeue } from '../test-utils/build-match-retest.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const CONTEXT = buildContext('/nowhere');
const REHEARSAL_FLAGS = ['--sensitive', 'app/auth/', '--unread-reason', 'scripts=Build scripts were out of time.'];

describe('queue categories', () => {
  it("records the export's scope and each category that a merged item's labels name, from its lens file", () => {
    const runDir = buildReviewedRun();

    runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...REHEARSAL_FLAGS], CONTEXT);

    const queue = readQueue(runDir);
    expect(queue.scope).toEqual(['.']);
    expect(queue.categories?.map(({ label }) => label)).toEqual([
      'OWASP Top 10:2025 A01',
      'OWASP Top 10:2025 A05',
      'Supplementary S03',
      'Supplementary S07',
    ]);
    expect(queue.categories?.[0]).toMatchObject({
      entry: 'A01',
      name: 'Broken Access Control',
      cwes: expect.arrayContaining([22, 862]),
      sources: ['https://top10.owasp.org/2025/'],
      entrySource: null,
    });
    expect(queue.categories?.[0]?.lookFor).toMatch(/^An action or a record that a user reaches/);
    expect(queue.categories?.[2]?.entrySource).toMatch(/^CWE Top 25 2025/);
  });

  it('refuses a run that neither records nor is given a brief, against whose directory a lens path resolves', () => {
    const runDir = buildReviewedRun();

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'missing-brief',
      path: null,
    });
    expect(existsSync(path.join(runDir, 'queue.json'))).toBe(false);
  });

  it('refuses a lens file that it cannot read, naming the path and the lens report, and writes nothing', () => {
    const runDir = buildReviewedRun();
    const reportFile = path.join(runDir, 'lenses', 'top10.json');
    const report = LensReportSchema.parse(JSON.parse(readFileSync(reportFile, 'utf8')));
    writeFileSync(reportFile, JSON.stringify({ ...report, lens: { ...report.lens, path: '/nowhere/lens.md' } }));

    const result = runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...REHEARSAL_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'missing-lens', path: '/nowhere/lens.md', report: 'top10' });
    expect(JSON.stringify(result)).toContain('/nowhere/lens.md');
    expect(existsSync(path.join(runDir, 'queue.json'))).toBe(false);
  });

  it('refuses a lens report whose entry the lens file does not contain', () => {
    const runDir = buildReviewedRun();
    const mergedFile = path.join(runDir, 'merged.json');
    const merged = MergedFileSchema.parse(JSON.parse(readFileSync(mergedFile, 'utf8')));
    const reportFile = path.join(runDir, 'lenses', 'top10.json');
    writeFileSync(reportFile, readFileSync(reportFile, 'utf8').replaceAll('"A05"', '"A99"'));
    const items = merged.items.map((item) => ({
      ...item,
      label: item.label.replace(' A05', ' A99'),
      labels: item.labels.map((label) => label.replace(' A05', ' A99')),
    }));
    writeFileSync(mergedFile, JSON.stringify({ ...merged, items }));

    expect(runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });
});

describe('queue categories in a retest', () => {
  it("gives a carried item's label its category, from the lens that `match` recorded on it", () => {
    const carried = { ...CARRIED_M02, label: 'OWASP Top 10:2025 A03', entry: 'A03' };
    const runDir = buildQueuedRetest({ match: { ...CARRYING_MATCH, carried: [carried] } });

    const categories = requeue(runDir).categories ?? [];

    expect(categories.find(({ label }) => label === 'OWASP Top 10:2025 A03')).toMatchObject({
      entry: 'A03',
      name: 'Software Supply Chain Failures',
    });
  });
});

describe('queue categories of added findings', () => {
  it("gives a reviewer-added finding's label its category, from the lens that the addition names", () => {
    const runDir = buildCompleteQueueRun();
    const added = { ...ADDED_FINDING, label: 'OWASP Top 10:2025 A03', entry: 'A03' };
    expect(runAdd(runDir, { reviewer: ADDING_REVIEWER, findings: [added] })).toMatchObject({ ok: true });
    writeFileSync(
      path.join(runDir, 'additions', 'refutation-01.json'),
      JSON.stringify({ items: [buildAddedRefutation('M04')] }),
    );

    expect(runQueue(runDir)).toMatchObject({ ok: true });

    expect(readQueue(runDir).categories?.find(({ label }) => label === 'OWASP Top 10:2025 A03')).toMatchObject({
      entry: 'A03',
      name: 'Software Supply Chain Failures',
    });
  });
});

// region | Helpers

/** Reads and parses `queue.json` from a run directory. */
function readQueue(runDir: string): QueueFile {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers

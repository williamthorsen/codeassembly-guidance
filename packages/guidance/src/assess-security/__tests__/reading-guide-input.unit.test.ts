import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { ReadingGuideSchema } from '../queue-input-schemas.ts';
import { QueueFileSchema } from '../queue-schemas.ts';
import {
  buildReadingGuideBatches,
  READING_GUIDE_BATCH_LINES,
  ReadingGuideInputSchema,
} from '../reading-guide-input.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildRecommendedRun } from '../test-utils/build-recommended-run.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';

const CONTEXT = buildContext('/nowhere');

describe('reading-guide-input', () => {
  it('writes one batch of the sensitive files with their line counts and the findings, and records it', () => {
    const runDir = buildRecommendedRun();

    const result = runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);

    const batch = {
      input: 'reading-guides/batch-01.json',
      output: 'reading-guides/guide-01.json',
      counts: { files: 1 },
    };
    expect(result).toEqual({ ok: true, batches: [batch] });
    expect(readRunRecord(runDir).readingGuideInput).toEqual({ batches: [batch] });
    const input = ReadingGuideInputSchema.parse(readJson(path.join(runDir, batch.input)));
    expect(input.files).toEqual([{ file: 'app/auth/session.ts', lines: 1, items: ['M01'] }]);
    expect(input.findings.map(({ id, file }) => `${id}@${file}`)).toEqual([
      'M01@app/auth/session.ts',
      'M02@app/db.ts',
      'M03@app/server.ts',
    ]);
    expect(input.findings[0]).not.toHaveProperty('severities');
  });

  it("lists an item under every sensitive file that holds one of its locations, with the finding's locations", () => {
    const runDir = buildRecommendedRun();
    addLocation(runDir, 'M02', { file: 'app/auth/session.ts', startLine: 1, endLine: null, sources: [] });

    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);

    const input = ReadingGuideInputSchema.parse(readJson(path.join(runDir, 'reading-guides', 'batch-01.json')));
    expect(input.files).toEqual([{ file: 'app/auth/session.ts', lines: 1, items: ['M01', 'M02'] }]);
    expect(input.findings.find(({ id }) => id === 'M02')?.locations).toEqual([
      { file: 'app/db.ts', startLine: expect.any(Number), endLine: null },
      { file: 'app/auth/session.ts', startLine: 1, endLine: null },
    ]);
  });

  it('refuses a run without a queue', () => {
    const result = runCli(['reading-guide-input', '--run-dir', buildReviewedRun()], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'missing-queue' });
  });

  it('refuses a second run', () => {
    const runDir = buildRecommendedRun();
    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);

    expect(runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

describe('buildReadingGuideBatches', () => {
  it('splits the files in path order at the line cap, and puts a file over the cap in a batch alone', () => {
    const lines: Record<string, number> = {
      'a.ts': 2000,
      'b.ts': 1000,
      'c.ts': 1,
      'd.ts': READING_GUIDE_BATCH_LINES + 1,
    };

    const batches = buildReadingGuideBatches([], ['d.ts', 'c.ts', 'b.ts', 'a.ts'], (file) => lines[file] ?? 0);

    expect(batches.map(({ files }) => files.map(({ file }) => file))).toEqual([['a.ts', 'b.ts'], ['c.ts'], ['d.ts']]);
  });

  it('returns no batches without sensitive files', () => {
    expect(buildReadingGuideBatches([], [], () => 1)).toEqual([]);
  });
});

describe('validate --kind reading-guide', () => {
  it('accepts a guide that covers its batch', () => {
    const { runDir, batch } = buildBatch();
    const file = writeGuide(runDir, [guide()]);

    expect(runCli(['validate', '--kind', 'reading-guide', '--file', file, '--batch', batch], CONTEXT)).toEqual({
      ok: true,
      kind: 'reading-guide',
      file,
    });
  });

  it.each([
    ['a missing file', [], 'does not cover app/auth/session.ts'],
    ['an extra file', [guide(), guide({ file: 'app/db.ts' })], 'outside its batch: app/db.ts'],
    [
      'a range past the last line',
      [guide({ decisions: [{ startLine: 1, endLine: 2, why: 'Signs the cookie.' }] })],
      'ends past line 1',
    ],
    ['a relying finding in the same file', [guide({ reliedOnBy: [relied('M01')] })], 'located in the same file'],
    ['an unknown relying finding', [guide({ reliedOnBy: [relied('M09')] })], "not one of the batch's findings"],
  ])('refuses %s', (_label, files, message) => {
    const { runDir, batch } = buildBatch();
    const file = writeGuide(runDir, files);

    expect(runCli(['validate', '--kind', 'reading-guide', '--file', file, '--batch', batch], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining(message),
    });
  });

  it('accepts a relying finding that has a location in the guided file and another elsewhere', () => {
    const { runDir, batch } = buildBatch();
    const input = ReadingGuideInputSchema.parse(readJson(batch));
    const findings = input.findings.map((finding) =>
      finding.id === 'M01'
        ? { ...finding, locations: [...(finding.locations ?? []), { file: 'app/db.ts', startLine: 1, endLine: null }] }
        : finding,
    );
    writeFileSync(batch, JSON.stringify({ ...input, findings }));
    const file = writeGuide(runDir, [guide({ reliedOnBy: [relied('M01')] })]);

    expect(runCli(['validate', '--kind', 'reading-guide', '--file', file, '--batch', batch], CONTEXT)).toMatchObject({
      ok: true,
    });
  });

  it('refuses a reading guide without --batch', () => {
    const { runDir } = buildBatch();
    const file = writeGuide(runDir, [guide()]);

    expect(runCli(['validate', '--kind', 'reading-guide', '--file', file], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
  });
});

describe('ReadingGuideSchema', () => {
  it.each([
    ['a file named twice', [guide(), guide()]],
    ['a range that ends before it starts', [guide({ decisions: [{ startLine: 3, endLine: 2, why: 'Checks.' }] })]],
    ['a relied-on check without findings', [guide({ reliedOnBy: [{ ...relied('M02'), items: [] }] })]],
    ['an empty purpose', [guide({ purpose: ' ' })]],
  ])('refuses %s', (_label, files) => {
    expect(ReadingGuideSchema.safeParse({ files }).success).toBe(false);
  });
});

// region | Helpers

/** Adds a location to the queue's row of one item, after the item's own. */
function addLocation(runDir: string, itemId: string, location: Record<string, unknown>): void {
  const file = path.join(runDir, 'queue.json');
  const queue = QueueFileSchema.parse(readJson(file));
  const rows = queue.rows.map((row) => {
    if (row.type !== 'finding' || row.item.id !== itemId) return row;
    const { file: itemFile, startLine, endLine, sources } = row.item;
    const own = { file: itemFile, startLine, endLine, sources };
    return { ...row, item: { ...row.item, locations: [own, location] } };
  });
  writeFileSync(file, JSON.stringify({ ...queue, rows }));
}

/** Writes a recommended run's reading-guide input and returns the run directory and its one batch's path. */
function buildBatch(): { runDir: string; batch: string } {
  const runDir = buildRecommendedRun();
  runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);
  return { runDir, batch: path.join(runDir, 'reading-guides', 'batch-01.json') };
}

/** Builds the guide of the recommended run's sensitive file, with the given fields replaced. */
function guide(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    file: 'app/auth/session.ts',
    purpose: 'Issues the session cookie.',
    decisions: [{ startLine: 1, endLine: 1, why: 'Sets the cookie flags.' }],
    reliedOnBy: [relied('M03')],
    ...overrides,
  };
}

/** Reads and parses a JSON file. */
function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Builds a relied-on check that the given finding relies on. */
function relied(item: string): Record<string, unknown> {
  return { startLine: 1, endLine: 1, check: 'The session lookup.', items: [item] };
}

/** Writes the run's first reading guide with the given files and returns its path. */
function writeGuide(runDir: string, files: ReadonlyArray<Record<string, unknown>>): string {
  const file = path.join(runDir, 'reading-guides', 'guide-01.json');
  writeFileSync(file, JSON.stringify({ files }));
  return file;
}

// endregion | Helpers

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { renderQueue } from '../queue-markdown.ts';
import { QueueFileSchema } from '../queue-schemas.ts';
import { buildAddedRun, runQueue } from '../test-utils/build-added-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  buildRecommendedRun,
  RECOMMENDED_RUN_QUEUE_FLAGS,
  writeRecommendations,
} from '../test-utils/build-recommended-run.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';
import { readQueue } from '../test-utils/read-run-file.ts';

const CONTEXT = buildContext('/nowhere');

const SESSION_GUIDE = {
  file: 'app/auth/session.ts',
  purpose: 'Issues the session cookie.',
  decisions: [{ startLine: 1, endLine: 1, why: 'Sets the cookie flags.' }],
  reliedOnBy: [{ startLine: 1, endLine: 1, check: 'The session lookup.', items: ['M03'] }],
};

describe('queue with challenges', () => {
  it('marks each finding with whether it needs a ruling, and leaves the challenge null before the challenge step', () => {
    const runDir = buildRecommendedRun();

    const rows = readQueue(runDir).rows.filter((row) => row.type === 'finding');

    expect(rows.map(({ id, ruling, challenge }) => ({ id, ruling, challenge }))).toEqual([
      { id: 'M01', ruling: { needed: true, reasons: ['severity'] }, challenge: null },
      { id: 'M02', ruling: { needed: false, reasons: [] }, challenge: null },
      { id: 'M03', ruling: { needed: true, reasons: ['severity'] }, challenge: null },
    ]);
  });

  it('attaches each challenge to its row and marks a disagreement as needing a ruling', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeChallenge(runDir, [
      agreeWith('M01'),
      { ...agreeWith('M02'), verdict: 'disagree', disposition: 'confirmed', argument: 'The query is concatenated.' },
      agreeWith('M03'),
    ]);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: true });
    const m02 = readQueue(runDir).rows.find((row) => row.id === 'M02');
    expect(m02).toMatchObject({
      challenge: { verdict: 'disagree', disposition: 'confirmed', evidence: ['app/db.ts:3'] },
      ruling: { needed: true, reasons: ['challenged'] },
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain(
      '### M02: OWASP Top 10:2025 A05: Injection\n\nNeeds your ruling: a challenger disagreed with the recommendation.\n',
    );
    expect(markdown).toContain(
      '- Challenge: disagrees, would be confirmed: The query is concatenated. (app/db.ts:3)\n',
    );
  });

  it('renders a consolidating recommendation and challenge with the rows that absorb the finding', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [
      { row: 'M01', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
      { row: 'M02', disposition: 'consolidated', into: ['M01'], reason: 'The same flaw as M01.' },
      { row: 'M03', disposition: 'confirmed', reason: 'Both lenses hold.' },
    ]);
    runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeChallenge(runDir, [
      agreeWith('M01'),
      agreeWith('M02'),
      { ...agreeWith('M03'), verdict: 'disagree', disposition: 'consolidated', into: ['M01', 'M02'] },
    ]);

    expect(
      runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT),
    ).toMatchObject({ ok: true });

    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain('- Recommendation: **consolidated** into M01: The same flaw as M01.');
    expect(markdown).toContain('- Challenge: disagrees, would be consolidated into M01, M02: ');
  });

  it('refuses a challenge that consolidates a finding into a row that the queue does not contain', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeChallenge(runDir, [
      agreeWith('M01'),
      { ...agreeWith('M02'), verdict: 'disagree', disposition: 'consolidated', into: ['M09'] },
      agreeWith('M03'),
    ]);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(JSON.stringify(result)).toContain('M02 is consolidated into M09');
  });

  it('refuses a recorded batch without its challenge', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: false, error: 'missing-challenge' });
  });

  it('refuses challenges that leave a finding row unchallenged', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeChallenge(runDir, [agreeWith('M01'), agreeWith('M02')]);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: false, error: 'invalid-input', message: expect.stringContaining('M03') });
  });

  it('reads and renders a queue written before challenges, rulings, scope, and categories', () => {
    const runDir = buildRecommendedRun();
    const { scope: _scope, repository: _repository, categories: _categories, ...queue } = readQueue(runDir);
    const earlier = {
      ...queue,
      rows: queue.rows.map((row) => {
        if (row.type !== 'finding') return row;
        const { challenge: _challenge, ruling: _ruling, ...rest } = row;
        return rest;
      }),
    };

    const parsed = QueueFileSchema.parse(earlier);

    const markdown = renderQueue(parsed);
    expect(markdown).toContain('### M01: Supplementary S07\n\nNeeds your ruling: rated high.\n');
    expect(markdown).toContain('#### M02: OWASP Top 10:2025 A05\n\n- Location: app/db.ts:3\n');
    expect(markdown).not.toContain('## Categories');
  });
});

describe('queue with added findings', () => {
  it('lists an added finding with its refutation and recommendation, and leaves it unchallenged', () => {
    const runDir = buildAddedRun({ refuted: true });

    const row = readQueue(runDir).rows.find(({ id }) => id === 'M04');

    expect(row).toMatchObject({
      type: 'finding',
      item: { added: { reviewer: 'Ada Reviewer', round: 1 } },
      refutation: { verdict: 'upheld' },
      recommendation: { disposition: 'confirmed' },
      challenge: null,
    });
  });

  it("refuses a round whose refutation the refuter has not written, and still refuses a lens row's missing challenge", () => {
    const runDir = buildAddedRun();

    expect(runQueue(runDir)).toMatchObject({
      ok: false,
      error: 'missing-refutation',
      message: expect.stringContaining('refutation-01.json'),
    });

    const unchallenged = buildAddedRun({ refuted: true });
    writeChallenge(unchallenged, [agreeWith('M01'), agreeWith('M02')]);
    expect(runQueue(unchallenged)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('M03'),
    });
  });

  it("refuses a later challenger's output that omits the added row of its batch", () => {
    const runDir = buildAddedRun({ refuted: true });
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeFileSync(path.join(runDir, 'challenges', 'challenge-02.json'), JSON.stringify({ items: [] }));

    expect(runQueue(runDir)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('M04'),
    });
  });
});

describe('queue with reading guides', () => {
  it("attaches each file's guide to its sensitive-code row and renders it under the row's files", () => {
    const runDir = buildRecommendedRun();
    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);
    writeGuide(runDir, [SESSION_GUIDE]);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: true });
    const { file: _file, ...guide } = SESSION_GUIDE;
    expect(readQueue(runDir).rows.find((row) => row.id === 'C01')).toMatchObject({
      byFile: [{ file: 'app/auth/session.ts', guide }],
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain(
      [
        '**`app/auth/session.ts`**: Issues the session cookie.',
        '- Decision, L1: Sets the cookie flags.',
        '- Relied on by M03, L1: The session lookup.',
      ].join('\n'),
    );
  });

  it('refuses a recorded batch without its guide', () => {
    const runDir = buildRecommendedRun();
    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({ ok: false, error: 'missing-reading-guide' });
  });

  it('refuses guides that leave a sensitive file without a guide', () => {
    const runDir = buildRecommendedRun();
    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);
    writeGuide(runDir, []);

    const result = runCli(
      ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
      CONTEXT,
    );

    expect(result).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('app/auth/session.ts'),
    });
  });

  it('reads and renders a queue written before reading guides and readers, naming each report by its stem', () => {
    const queue = readQueue(buildRecommendedRun());
    const earlier = {
      ...queue,
      rows: queue.rows.map((row) =>
        row.type === 'sensitive-code'
          ? { ...row, byFile: row.byFile?.map(({ guide: _guide, readers: _readers, ...entry }) => entry) }
          : row,
      ),
    };

    expect(renderQueue(QueueFileSchema.parse(earlier))).toContain('| app/auth/session.ts | M01 | supplementary |');
  });
});

// region | Helpers

/** Builds a challenge item that agrees with its row's recommendation. */
function agreeWith(row: string): Record<string, unknown> {
  return { row, verdict: 'agree', argument: 'The recommendation holds.', evidence: ['app/db.ts:3'] };
}

/** Writes the run's first challenge with the given items. */
function writeChallenge(runDir: string, items: ReadonlyArray<Record<string, unknown>>): void {
  writeFileSync(path.join(runDir, 'challenges', 'challenge-01.json'), JSON.stringify({ items }));
}

/** Writes the run's first reading guide with the given files. */
function writeGuide(runDir: string, files: ReadonlyArray<Record<string, unknown>>): void {
  writeFileSync(path.join(runDir, 'reading-guides', 'guide-01.json'), JSON.stringify({ files }));
}

// endregion | Helpers

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { MergedFileSchema, type MergedItem } from '../merge-schemas.ts';
import { decideRuling, splitReportName } from '../queue.ts';
import type { ChallengeItem, QueueEntry } from '../queue-input-schemas.ts';
import { renderQueue } from '../queue-markdown.ts';
import { QueueFileSchema, type RulingReason } from '../queue-schemas.ts';
import { locateRow } from '../queue-view.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  buildRecommendedRun,
  RECOMMENDED_RUN_QUEUE_FLAGS,
  writeRecommendations,
} from '../test-utils/build-recommended-run.ts';
import { buildReviewedRun, REFUTATION } from '../test-utils/build-reviewed-run.ts';

const CONTEXT = buildContext('/nowhere');
const SESSION_GUIDE = {
  file: 'app/auth/session.ts',
  purpose: 'Issues the session cookie.',
  decisions: [{ startLine: 1, endLine: 1, why: 'Sets the cookie flags.' }],
  reliedOnBy: [{ startLine: 1, endLine: 1, check: 'The session lookup.', items: ['M03'] }],
};
const REHEARSAL_FLAGS = ['--sensitive', 'app/auth/', '--unread-reason', 'scripts=Build scripts were out of time.'];

describe('queue', () => {
  it('puts a row in the queue for every trigger and records the queue in the run record', () => {
    const runDir = buildReviewedRun();

    const result = runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    expect(result).toEqual({
      ok: true,
      output: 'queue.json',
      markdown: 'queue.md',
      html: 'queue.html',
      counts: {
        rowsByType: {
          finding: 3,
          'follow-up': 0,
          'dismissed-lead': 1,
          'untraced-flow': 1,
          'sensitive-code': 1,
          coverage: 1,
        },
        recommendedRows: 0,
      },
      rows: [
        { id: 'M01', type: 'finding' },
        { id: 'M02', type: 'finding' },
        { id: 'M03', type: 'finding' },
        { id: 'semgrep-01', type: 'dismissed-lead' },
        { id: 'U01', type: 'untraced-flow' },
        { id: 'C01', type: 'sensitive-code' },
        { id: 'G01', type: 'coverage' },
      ],
      sensitiveFiles: [{ file: 'app/auth/session.ts', rows: ['C01'], items: ['M01'] }],
    });
    const queue = readQueue(runDir);
    expect(queue.rows.find((row) => row.id === 'C01')).toMatchObject({
      path: 'app/auth',
      files: ['app/auth/session.ts'],
      items: ['M01'],
      reports: ['supplementary'],
      byFile: [
        {
          file: 'app/auth/session.ts',
          items: ['M01'],
          reports: ['supplementary'],
          readers: [{ label: 'Supplementary', batch: null }],
          guide: null,
        },
      ],
      reading: null,
    });
    expect(queue.rows.find((row) => row.id === 'G01')).toMatchObject({
      directory: 'scripts',
      files: ['scripts/build.ts'],
      reason: 'Build scripts were out of time.',
    });
    expect(readRunRecord(runDir).queue).toEqual({
      output: 'queue.json',
      markdown: 'queue.md',
      html: 'queue.html',
      sensitive: ['app/auth'],
      unreadReasons: { scripts: 'Build scripts were out of time.' },
      recommendations: null,
      counts: {
        rowsByType: {
          finding: 3,
          'follow-up': 0,
          'dismissed-lead': 1,
          'untraced-flow': 1,
          'sensitive-code': 1,
          coverage: 1,
        },
      },
    });
  });

  it('renders each row with the fields that the brief lists, conditions in words', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [
      { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
      { row: 'M03', disposition: 'changed', likelihood: 3, impact: 3, condition: null, reason: 'Any user.' },
    ]);

    runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain(
      [
        '- Lens severity: critical (L3×I3); high (L2×I3), when the victim is an admin',
        '- Confidence: medium',
        '- Refuter: upheld at high (L2×I3), when the victim is an admin: No owner check.',
        '- Recommendation: changed to critical (L3×I3): Any user.',
        '- Challenge: —',
      ].join('\n'),
    );
    expect(markdown).toContain(
      '| M02 | OWASP Top 10:2025 A05 | app/db.ts:3 | medium (L1×I3) | rejected: The refuter is right. |',
    );
    expect(markdown).toContain(
      '| semgrep-01 | semgrep | rule | app/server.ts:1 | top10: The input is a constant. | — |',
    );
    expect(markdown).toContain('| U01 | app/queue.ts:8 | The job leaves the process. | M03 | yes | — |');
    expect(markdown).toContain(
      '### C01: app/auth\n\nReading note: —\n\n| File | Findings | Read by |\n| --- | --- | --- |\n| app/auth/session.ts | M01 | Supplementary |',
    );
    expect(markdown).toContain('| G01 | scripts | 1 | Build scripts were out of time. | — |');
    expect(readRunRecord(runDir).queue?.recommendations).toBe('recommendations.json');
  });

  it('leads with the findings that need a ruling, then the sensitive code, then one line per other class', () => {
    const runDir = buildRecommendedRun();

    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');

    const headings = markdown
      .matchAll(/^#{2,3} (.+)$/gm)
      .map(([, heading]) => heading)
      .toArray();
    expect(headings).toEqual([
      'Findings that need a ruling',
      'M01: Supplementary S07',
      'M03: OWASP Top 10:2025 A01',
      'Sensitive code to read',
      'C01: app/auth',
      'Other rows',
      'All other rows',
      'Other findings',
      'Dismissed leads',
      'Untraced flows',
      'Unread files',
    ]);
    expect(markdown).toContain('Every row not named takes its recommendation');
    expect(markdown).toContain('A reply of "as recommended" does not cover these files');
    const sensitive = markdown.slice(markdown.indexOf('## Sensitive code'), markdown.indexOf('## Other rows'));
    for (const term of ['dispose', 'all-clear', 'confirmed', 'rejected']) expect(sensitive).not.toContain(term);
    expect(markdown).toContain('- **Other findings**: 1: 1 rejected. Exceptions: M02 (rejected). Findings that');
    expect(markdown).toContain('- **Dismissed leads**: 1: 1 without a recommendation. Exceptions: semgrep-01 (none).');
  });

  it('lists each sensitive file once, those without findings first, in queue.md and the result', () => {
    const runDir = buildReviewedRun();
    const flags = ['--sensitive', 'app/auth', '--sensitive', '.', '--unread-reason', 'scripts=Out of time.'];

    const result = runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT);

    expect(result).toMatchObject({
      ok: true,
      sensitiveFiles: [
        { file: 'scripts/build.ts', rows: ['C02'], items: [] },
        { file: 'app/auth/session.ts', rows: ['C01', 'C02'], items: ['M01'] },
        { file: 'app/db.ts', rows: ['C02'], items: ['M02'] },
        { file: 'app/server.ts', rows: ['C02'], items: ['M03'] },
      ],
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    const c02 = markdown.slice(markdown.indexOf('### C02: .'));
    const files = c02
      .matchAll(/^\| ((?:app|scripts)\/\S+) \|/gm)
      .map(([, file]) => file)
      .toArray();
    expect(files).toEqual(['scripts/build.ts', 'app/auth/session.ts', 'app/db.ts', 'app/server.ts']);
    expect(c02).toContain('| scripts/build.ts | none | no lens |');
  });

  it('leaves the coverage section out of a review at full depth, whose coverage is complete', () => {
    const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });
    updateRunRecord(runDir, ({ readingDepth: _readingDepth, ...record }) =>
      record.coverage === undefined
        ? record
        : { ...record, coverage: { ...record.coverage, complete: true, groups: [] } },
    );

    expect(runCli(['queue', '--run-dir', runDir, '--unread-reason', 'scripts=x'], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({
      ok: true,
      counts: { rowsByType: { coverage: 0 } },
    });
    expect(readFileSync(path.join(runDir, 'queue.md'), 'utf8')).not.toContain('Unread files');
  });

  it('refuses a review at full depth whose recorded coverage is incomplete', () => {
    const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });
    updateRunRecord(runDir, ({ readingDepth: _readingDepth, ...record }) => record);

    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'incomplete-coverage' });
  });

  describe('a review at a risk-based depth', () => {
    it('queues each group of unread files with its reason, and states the depth', () => {
      const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });

      expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({
        ok: false,
        error: 'missing-unread-reasons',
        directories: ['scripts'],
      });
      expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
        ok: true,
        counts: { rowsByType: { coverage: 1 } },
      });
      const queue = readQueue(runDir);
      expect(queue.readingDepth).toEqual({ depth: 'risk-based', reason: 'Out of time.' });
      expect(queue.rows.find((row) => row.id === 'G01')).toMatchObject({
        directory: 'scripts',
        reason: 'Build scripts were out of time.',
      });
      const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
      expect(markdown).toContain('purpose: review, reading depth: risk-based (Out of time.).');
      expect(markdown).toContain('### Unread files\n');
    });

    it('queues no coverage rows when coverage is complete, and still states the depth', () => {
      const runDir = buildReviewedRun({ purpose: 'review', readingDepth: 'risk-based' });
      updateRunRecord(runDir, (record) =>
        record.coverage === undefined
          ? record
          : { ...record, coverage: { ...record.coverage, complete: true, groups: [] } },
      );

      expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({
        ok: true,
        counts: { rowsByType: { coverage: 0 } },
      });
      expect(readFileSync(path.join(runDir, 'queue.md'), 'utf8')).toContain('reading depth: risk-based (Out of time.)');
    });
  });

  it('replaces the queue on a second run, keeping the row IDs', () => {
    const runDir = buildReviewedRun();
    runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);
    writeRecommendations(runDir, [{ row: 'U01', disposition: 'rejected', reason: 'Trace it.' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: true,
      counts: { recommendedRows: 1 },
    });
    expect(readQueue(runDir).rows.find((row) => row.id === 'U01')?.recommendation).toEqual({
      disposition: 'rejected',
      reason: 'Trace it.',
    });
    expect(readFileSync(path.join(runDir, 'queue.html'), 'utf8')).toContain('Exceptions: U01 (rejected)');
  });

  it('puts each reading note on its sensitive-code row, without a recommendation', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [], [{ row: 'C01', note: 'M01 is in the session cookie; read its flags.' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: true,
      counts: { recommendedRows: 0 },
    });
    expect(readQueue(runDir).rows.find((row) => row.id === 'C01')).toMatchObject({
      reading: 'M01 is in the session cookie; read its flags.',
      recommendation: null,
    });
  });

  it('refuses a reading note for a row that the queue does not contain', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [], [{ row: 'C02', note: 'n' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it.each([
    ['a missing refutation', { refutation: null }, REHEARSAL_FLAGS, 'missing-refutation'],
    [
      'a refutation without every item',
      { refutation: { items: REFUTATION.items.slice(1) } },
      REHEARSAL_FLAGS,
      'invalid-input',
    ],
    ['a group of unread files without a reason', {}, ['--sensitive', 'app/auth'], 'missing-unread-reasons'],
    [
      'a reason for a directory without unread files',
      {},
      [...REHEARSAL_FLAGS, '--unread-reason', 'app=x'],
      'invalid-args',
    ],
    ['a sensitive path that covers no exported file', {}, [...REHEARSAL_FLAGS, '--sensitive', 'lib'], 'invalid-args'],
    ['a sensitive path given twice', {}, [...REHEARSAL_FLAGS, '--sensitive', 'app/auth'], 'invalid-args'],
  ] as const)('refuses %s and writes nothing', (_label, options, flags, error) => {
    const runDir = buildReviewedRun(options);

    expect(runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT)).toMatchObject({ ok: false, error });
    expect(existsSync(path.join(runDir, 'queue.json'))).toBe(false);
    expect(readRunRecord(runDir).queue).toBeUndefined();
  });

  it.each([
    ['an unknown row', { row: 'M09', disposition: 'confirmed', reason: 'x' }],
    [
      '`changed` on a row that is not a finding',
      { row: 'U01', disposition: 'changed', likelihood: 1, impact: 1, reason: 'x' },
    ],
    ['`confirmed` on sensitive code', { row: 'C01', disposition: 'confirmed', reason: 'x' }],
  ])('refuses a recommendation for %s', (_label, entry) => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [entry]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });

  it.each([
    [
      'into a row that the queue does not contain',
      [{ row: 'M01', into: ['M09'], disposition: 'consolidated', reason: 'x' }],
      'which the queue has no finding row for',
    ],
    [
      'of a row that is not a finding',
      [{ row: 'U01', into: ['M01'], disposition: 'consolidated', reason: 'x' }],
      'U01 is not a finding',
    ],
    [
      'into a consolidated row',
      [
        { row: 'M01', into: ['M02'], disposition: 'consolidated', reason: 'x' },
        { row: 'M02', into: ['M03'], disposition: 'consolidated', reason: 'x' },
      ],
      'M01 is consolidated into M02, which is itself consolidated',
    ],
    [
      'into a rejected row',
      [
        { row: 'M01', into: ['M02'], disposition: 'consolidated', reason: 'x' },
        { row: 'M02', disposition: 'rejected', reason: 'x' },
      ],
      'M01 is consolidated into M02, which is itself rejected',
    ],
  ])('refuses a consolidation %s', (_label, entries, message) => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, entries);

    const result = runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(JSON.stringify(result)).toContain(message);
  });

  it('accepts a consolidation into a row without a recommendation', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [{ row: 'M01', into: ['M02', 'M03'], disposition: 'consolidated', reason: 'x' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({ ok: true });
  });

  it('accepts a recommendation for `confirmed` on an item with two severities', () => {
    const runDir = buildReviewedRun();
    writeRecommendations(runDir, [{ row: 'M03', disposition: 'confirmed', reason: 'Both lenses hold.' }]);

    expect(runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT)).toMatchObject({ ok: true });
  });

  it('puts an item in the sensitive-code row of a file that holds only its second location', () => {
    const runDir = buildReviewedRun();
    const mergedFile = path.join(runDir, 'merged.json');
    const merged = MergedFileSchema.parse(JSON.parse(readFileSync(mergedFile, 'utf8')));
    const items = merged.items.map((item) =>
      item.id === 'M02'
        ? {
            ...item,
            locations: [
              { file: item.file, startLine: item.startLine, endLine: item.endLine, sources: item.sources },
              { file: 'app/auth/session.ts', startLine: 1, endLine: null, sources: item.sources },
            ],
          }
        : item,
    );
    writeFileSync(mergedFile, JSON.stringify({ ...merged, items }));

    const result = runCli(['queue', '--run-dir', runDir, ...REHEARSAL_FLAGS], CONTEXT);

    expect(result).toMatchObject({ sensitiveFiles: [{ file: 'app/auth/session.ts', items: ['M01', 'M02'] }] });
    const row = readQueue(runDir).rows.find(({ id }) => id === 'C01');
    expect(row).toMatchObject({
      items: ['M01', 'M02'],
      byFile: [{ file: 'app/auth/session.ts', items: ['M01', 'M02'] }],
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    const m02 = readQueue(runDir).rows.find(({ id }) => id === 'M02');
    expect(m02 === undefined ? undefined : locateRow(m02)).toBe('app/db.ts:3 (+1)');
    expect(markdown).toContain('app/db.ts:3 (top10/F02); app/auth/session.ts:1 (top10/F02)');
  });

  it('reports missing-merge before a merge', () => {
    const runDir = buildReviewedRun();
    updateRunRecord(runDir, ({ merge: _merge, ...record }) => record);

    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'missing-merge' });
  });

  it('reports missing-coverage before coverage', () => {
    const runDir = buildReviewedRun();
    updateRunRecord(runDir, ({ coverage: _coverage, ...record }) => record);

    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'missing-coverage' });
  });
});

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

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: true });
    const m02 = readQueue(runDir).rows.find((row) => row.id === 'M02');
    expect(m02).toMatchObject({
      challenge: { verdict: 'disagree', disposition: 'confirmed', evidence: ['app/db.ts:3'] },
      ruling: { needed: true, reasons: ['challenged'] },
    });
    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain('### M02: OWASP Top 10:2025 A05\n\n- Needs a ruling: challenged\n');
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
    runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeChallenge(runDir, [
      agreeWith('M01'),
      agreeWith('M02'),
      { ...agreeWith('M03'), verdict: 'disagree', disposition: 'consolidated', into: ['M01', 'M02'] },
    ]);

    expect(runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT)).toMatchObject({ ok: true });

    const markdown = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(markdown).toContain('consolidated into M01: The same flaw as M01.');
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

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(JSON.stringify(result)).toContain('M02 is consolidated into M09');
  });

  it('refuses a recorded batch without its challenge', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'missing-challenge' });
  });

  it('refuses challenges that leave a finding row unchallenged', () => {
    const runDir = buildRecommendedRun();
    runCli(['challenge-input', '--run-dir', runDir], CONTEXT);
    writeChallenge(runDir, [agreeWith('M01'), agreeWith('M02')]);

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input', message: expect.stringContaining('M03') });
  });

  it('reads and renders a queue written before challenges and rulings', () => {
    const runDir = buildRecommendedRun();
    const queue = readQueue(runDir);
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
    expect(markdown).toContain('### M01: Supplementary S07\n\n- Needs a ruling: severity\n');
    expect(markdown).toContain('| M02 | OWASP Top 10:2025 A05 | app/db.ts:3 |');
  });
});

describe('queue with reading guides', () => {
  it("attaches each file's guide to its sensitive-code row and renders it under the row's files", () => {
    const runDir = buildRecommendedRun();
    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);
    writeGuide(runDir, [SESSION_GUIDE]);

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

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

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

    expect(result).toMatchObject({ ok: false, error: 'missing-reading-guide' });
  });

  it('refuses guides that leave a sensitive file without a guide', () => {
    const runDir = buildRecommendedRun();
    runCli(['reading-guide-input', '--run-dir', runDir], CONTEXT);
    writeGuide(runDir, []);

    const result = runCli(['queue', '--run-dir', runDir, ...RECOMMENDED_RUN_QUEUE_FLAGS], CONTEXT);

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

describe('splitReportName', () => {
  it.each([
    ['owasp-top-10-17', { stem: 'owasp-top-10', batch: 17 }],
    ['supplementary', { stem: 'supplementary', batch: null }],
  ])('splits %s into its stem and batch', (name, expected) => {
    expect(splitReportName(name)).toEqual(expected);
  });
});

describe('decideRuling', () => {
  it.each<[string, Omit<QueueEntry, 'row'> | null, Omit<ChallengeItem, 'row'> | null, RulingReason[]]>([
    ['a rejected high finding', { disposition: 'rejected', reason: 'r' }, null, ['severity']],
    ['a high finding without a recommendation', null, null, ['severity', 'no-recommendation']],
    [
      'a high finding changed to medium',
      { disposition: 'changed', likelihood: 1, impact: 3, reason: 'r' },
      null,
      ['severity'],
    ],
    [
      'a high finding whose challenger disagrees on the severity alone',
      { disposition: 'changed', likelihood: 1, impact: 3, reason: 'r' },
      { verdict: 'disagree', disposition: 'changed', likelihood: 2, impact: 3, argument: 'a', evidence: ['f:1'] },
      ['severity', 'challenged'],
    ],
  ])('decides %s', (_label, recommendation, challenge, reasons) => {
    const [item] = buildMergedItems();
    if (item === undefined) throw new Error('expected a merged item');

    expect(decideRuling(item, recommendation, challenge)).toEqual({ needed: reasons.length > 0, reasons });
  });

  it('needs a ruling for a medium finding only when the recommendation raises it to high', () => {
    const medium = buildMergedItems()[1];
    if (medium === undefined) throw new Error('expected a second merged item');

    expect(decideRuling(medium, { disposition: 'rejected', reason: 'r' }, null)).toEqual({
      needed: false,
      reasons: [],
    });
    expect(decideRuling(medium, { disposition: 'changed', likelihood: 2, impact: 3, reason: 'r' }, null)).toEqual({
      needed: true,
      reasons: ['severity'],
    });
  });
});

// region | Helpers

/** Builds a challenge item that agrees with its row's recommendation. */
function agreeWith(row: string): Record<string, unknown> {
  return { row, verdict: 'agree', argument: 'The recommendation holds.', evidence: ['app/db.ts:3'] };
}

/** Returns the merged items of a recommended run, the first of them high and the second medium. */
function buildMergedItems(): MergedItem[] {
  const runDir = buildRecommendedRun();
  return MergedFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'merged.json'), 'utf8'))).items;
}

/** Reads and validates the run directory's `queue.json`. */
function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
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

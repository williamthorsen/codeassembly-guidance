import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { type FollowUpRow, type QueueFile, QueueFileSchema } from '../queue-schemas.ts';
import { buildQueueView } from '../queue-view.ts';
import { appendRecords } from '../records.ts';
import { buildQueuedRetest, M03_APPROVED, OUTSIDE_M03, requeue } from '../test-utils/build-match-retest.ts';
import { buildFindingText, buildFollowUp, buildRuling } from '../test-utils/build-records.ts';

const NOW = new Date('2026-12-19T12:00:00.000Z');

describe('queue in a retest', () => {
  it("states each linked and carried row's earlier finding with its status before the run", () => {
    const runDir = buildQueuedRetest();

    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    const earlierOf = new Map(queue.rows.flatMap((row) => (row.type === 'finding' ? [[row.id, row.earlier]] : [])));
    expect(Object.fromEntries(earlierOf)).toEqual({
      M06: [],
      M07: [{ finding: 'M01', kind: 'link', status: 'fixed' }],
      M08: [{ finding: 'M02', kind: 'carried', status: 'not-retested' }],
    });
    for (const file of ['queue.md', 'queue.html']) {
      // Strip the page's tags, which wrap each row ID in a link.
      const text = readFileSync(path.join(runDir, file), 'utf8').replaceAll(/<[^>]+>/g, '');
      expect(text).toContain('M01 linked, fixed before this run');
      expect(text).toContain('M02 carried, not-retested before this run');
    }
  });
});

describe('follow-up rows', () => {
  it('queues each unresolved finding and each linked resolved one, without the duplicate', () => {
    const queue = requeue(buildQueuedRetest());

    expect(listFollowUpRows(queue).map(({ id, status, required }) => [id, status, required])).toEqual([
      ['M01', 'fixed', false],
      ['M02', 'not-retested', true],
      ['M03', 'not-retested', true],
    ]);
    expect(findRow(queue, 'M02')).toMatchObject({
      evidence: { observation: 'O02', file: 'app/db.ts', startLine: 3 },
      recommendation: null,
      followUp: null,
    });
  });

  it('gives a row the locations that the client was given for its finding, the first as its primary', () => {
    const queue = requeue(buildQueuedRetest({ retest: { approved: { M03: M03_APPROVED } } }));

    expect(findRow(queue, 'M03').evidence).toMatchObject({
      file: 'app/gone.ts',
      startLine: 2,
      endLine: 4,
      locations: M03_APPROVED.locations.map((position) => ({ ...position, sources: [] })),
    });
    expect(findRow(queue, 'M02').evidence).toMatchObject({ file: 'app/db.ts', startLine: 3 });
  });

  it('prefills `open` from a confirmed link or carried observation, allowing only `open` and `duplicate-of`', () => {
    const queue = requeue(buildQueuedRetest());

    expect(findRow(queue, 'M01')).toMatchObject({
      link: { kind: 'link', row: 'M07', decision: 'confirmed', source: 'recommendation' },
      allowed: [
        { outcome: 'open', condition: null },
        { outcome: 'duplicate-of', condition: 'when the flaw is that of M02, M03' },
      ],
      prefill: { outcome: 'open', reason: 'M07 confirms the flaw at this commit.' },
    });
    expect(findRow(queue, 'M02')).toMatchObject({
      link: { kind: 'carried', row: 'M08', reason: null, decision: 'confirmed' },
      prefill: { outcome: 'open', reason: 'M08 confirms the flaw at this commit.' },
    });
  });

  it('prefills `not-retested` with the reason for code outside the export', () => {
    const queue = requeue(buildQueuedRetest());

    expect(findRow(queue, 'M03')).toMatchObject({
      link: { kind: 'outside-export', row: null, decision: null },
      allowed: [
        { outcome: 'not-retested', condition: null },
        { outcome: 'duplicate-of', condition: 'when the flaw is that of M01, M02' },
      ],
      prefill: { outcome: 'not-retested', reason: OUTSIDE_M03.reason },
    });
  });

  it('leaves a rejected link without a prefill, and states conditions for one without a decision', () => {
    const queue = requeue(
      buildQueuedRetest({
        recommendations: [{ row: 'M08', disposition: 'rejected', reason: 'The query is bound now.' }],
      }),
    );

    expect(findRow(queue, 'M02')).toMatchObject({
      link: { decision: 'rejected', source: 'recommendation' },
      allowed: [
        { outcome: 'fixed', condition: null },
        { outcome: 'false-positive', condition: null },
        { outcome: 'duplicate-of', condition: expect.any(String) },
      ],
      prefill: null,
    });
    expect(findRow(queue, 'M01')).toMatchObject({
      link: { decision: null, source: null },
      allowed: [
        { outcome: 'open', condition: 'when M07 is confirmed' },
        { outcome: 'fixed', condition: 'when M07 is rejected' },
        { outcome: 'false-positive', condition: 'when M07 is rejected' },
        { outcome: 'duplicate-of', condition: expect.any(String) },
      ],
      prefill: null,
    });
  });

  it('decides a link by its ruling over its recommendation, and shows the follow-up in force', () => {
    const runDir = buildQueuedRetest();
    appendRecords(
      runDir,
      [
        buildRuling({ observation: 'O08', ruling: { decision: 'rejected' } }),
        buildFollowUp({ finding: 'M02', outcome: 'fixed', observation: 'O08' }),
      ],
      NOW,
    );

    expect(findRow(requeue(runDir), 'M02')).toMatchObject({
      link: { decision: 'rejected', source: 'ruling' },
      prefill: null,
      followUp: { outcome: 'fixed', observation: 'O08', duplicateOf: null, reviewer: 'Reviewer' },
    });
  });

  it('refuses to consolidate a row that a follow-up row links, and consolidates one that none links', () => {
    expect(() =>
      buildQueuedRetest({
        recommendations: [{ row: 'M07', disposition: 'consolidated', into: ['M06'], reason: 'Same flaw.' }],
      }),
    ).toThrow('M07 reports earlier finding M01, so it cannot be consolidated');
    expect(() =>
      buildQueuedRetest({
        recommendations: [{ row: 'M06', disposition: 'consolidated', into: ['M07'], reason: 'Same flaw.' }],
      }),
    ).not.toThrow();
  });

  it('refuses a recommendation for a follow-up row', () => {
    expect(() =>
      buildQueuedRetest({ recommendations: [{ row: 'M02', disposition: 'confirmed', reason: 'Still open.' }] }),
    ).toThrow('M02 is a follow-up row, which takes a follow-up');
  });
});

describe('the gaps before the seal', () => {
  it('are null while the run has no ruling or follow-up', () => {
    expect(requeue(buildQueuedRetest()).gaps).toBeNull();
  });

  it('list unruled observations, contradicting follow-ups, and missing follow-ups once the run has drafts', () => {
    const runDir = buildQueuedRetest();
    const [ruling] = appendRecords(
      runDir,
      [buildRuling({ observation: 'O08' }), buildFollowUp({ finding: 'M02', outcome: 'open', observation: 'O08' })],
      NOW,
    );
    const rejection = buildRuling({
      observation: 'O08',
      ruling: { decision: 'rejected' },
      supersedes: ruling?.id ?? null,
    });
    appendRecords(runDir, [rejection], NOW);
    const queue = requeue(runDir);

    expect(queue.gaps).toEqual({ unruled: ['O06', 'O07'], contradicting: ['M02'], missing: ['M03'], untexted: [] });
  });

  it('lists each confirmed observation that an open follow-up cites or the seal mints, until it has a text', () => {
    const runDir = buildQueuedRetest();
    appendRecords(
      runDir,
      [
        buildRuling({ observation: 'O06' }),
        buildRuling({ observation: 'O08' }),
        buildFollowUp({ finding: 'M02', outcome: 'open', observation: 'O08' }),
        buildFindingText({ observation: 'O06' }),
      ],
      NOW,
    );

    const queue = requeue(runDir);

    expect(queue.gaps?.untexted).toEqual(['O08']);
    expect(buildQueueView(queue).gaps).toContainEqual({
      row: 'M08',
      text: 'the finding has no approved client-facing text',
    });
  });
});

// region | Helpers

/** Returns the queue's follow-up row with the ID, failing when it is absent. */
function findRow(queue: QueueFile, id: string): FollowUpRow {
  const row = listFollowUpRows(queue).find((candidate) => candidate.id === id);
  if (row === undefined) throw new Error(`the queue has no follow-up row ${id}`);
  return row;
}

/** Returns the queue's follow-up rows in queue order. */
function listFollowUpRows(queue: QueueFile): FollowUpRow[] {
  return queue.rows.flatMap((row) => (row.type === 'follow-up' ? [row] : []));
}

// endregion | Helpers

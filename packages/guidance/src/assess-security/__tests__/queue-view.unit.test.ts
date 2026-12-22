import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { listFindingFields, listFollowUpFields, readTopSeverity } from '../queue-format.ts';
import { QueueFileSchema, type RulingReason } from '../queue-schemas.ts';
import { buildClassTable, buildQueueView, formatTally, listFindingRows, locateRow } from '../queue-view.ts';
import { appendRecords } from '../records.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildQueuedRetest, M03_APPROVED, requeue } from '../test-utils/build-match-retest.ts';
import { buildFollowUp } from '../test-utils/build-records.ts';

/** A retest whose carried M08 is recommended rejected, so that M02 needs the reviewer's outcome. */
const REJECTED_M07 = [{ row: 'M08', disposition: 'rejected', reason: 'The query is bound now.' }];

const NOW = new Date('2026-12-19T12:00:00.000Z');

const UNRECOMMENDED_TALLY = '1 row. 1 without a recommendation, which the reply must name.';

describe('buildQueueView', () => {
  it('lists the findings that need a ruling by highest severity, with their reasons', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(view.rulings.map(({ row, reasons }) => [row.id, readTopSeverity(row), reasons])).toEqual([
      ['M03', 'critical', ['severity']],
      ['M01', 'high', ['severity']],
      ['M02', 'medium', ['challenged']],
    ]);
    expect(view.sensitive.map(({ id }) => id)).toEqual(['C01']);
  });

  it('orders rulings of one severity by whether a challenger disputed them, then by ID', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const finding = queue.rows.find((row) => row.type === 'finding' && row.id === 'M01');
    if (finding?.type !== 'finding') throw new Error('the fixture has no M01');
    const rule = (id: string, reasons: RulingReason[]) => ({ ...finding, id, ruling: { needed: true, reasons } });
    const rows = [rule('M09', ['severity']), rule('M08', ['severity', 'challenged']), rule('M07', ['severity'])];

    const view = buildQueueView({ ...queue, rows });

    expect(view.rulings.map(({ row }) => row.id)).toEqual(['M08', 'M07', 'M09']);
  });

  it('counts each kind of row and picks the first row of each kind', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(view.rowCounts).toEqual([
      { type: 'finding', count: 3 },
      { type: 'dismissed-lead', count: 1 },
      { type: 'untraced-flow', count: 1 },
      { type: 'sensitive-code', count: 1 },
      { type: 'coverage', count: 1 },
    ]);
    expect(view.firstRows.map(({ id }) => id)).toEqual(['M01', 'semgrep-01', 'U01', 'C01', 'G01']);
  });

  it('collapses each other class with its tally and its exceptions, and states an empty class as none', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(
      view.classes.map((queueClass) => ({
        type: queueClass.type,
        tally: formatTally(queueClass),
        exceptions: queueClass.exceptions.map(({ id }) => id),
      })),
    ).toEqual([
      { type: 'finding', tally: 'none', exceptions: [] },
      { type: 'dismissed-lead', tally: UNRECOMMENDED_TALLY, exceptions: ['semgrep-01'] },
      { type: 'untraced-flow', tally: UNRECOMMENDED_TALLY, exceptions: ['U01'] },
      { type: 'coverage', tally: UNRECOMMENDED_TALLY, exceptions: ['G01'] },
    ]);
  });

  it('orders a tally by count and leaves a confirmed row out of the exceptions', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const lead = queue.rows.find((row) => row.type === 'dismissed-lead');
    if (lead === undefined) throw new Error('the fixture has no dismissed lead');
    const recommend = (id: string, disposition: 'confirmed' | 'rejected') => ({
      ...lead,
      id,
      recommendation: { disposition, reason: 'Checked.' },
    });
    const rows = [recommend('a-01', 'rejected'), recommend('a-02', 'confirmed'), recommend('a-03', 'confirmed')];

    const [, leads] = buildQueueView({ ...queue, rows }).classes;

    expect(leads === undefined ? undefined : formatTally(leads)).toBe(
      '3 rows. Recommended: 2 confirmed, 1 rejected; each applies unless the reply names the row.',
    );
    expect(leads?.exceptions.map(({ id }) => id)).toEqual(['a-01']);
  });
});

describe('unread files in the view', () => {
  it("names every file of a group as code, in the group's order", () => {
    const queue = readQueue(buildCompleteQueueRun());
    const rows = queue.rows
      .filter((row) => row.type === 'coverage')
      .map((row) => ({ ...row, files: ['scripts/build.ts', 'scripts/a b.ts'] }));

    const table = buildClassTable({ type: 'coverage', rows });

    expect(table.rows.map((cells) => cells[table.header.indexOf('Files')])).toEqual([
      '`scripts/build.ts`, `scripts/a b.ts`',
    ]);
  });
});

describe('closed and attempted traces', () => {
  it("shows a finding row's closed traces and an untraced row's closing read", () => {
    const queue = readQueue(buildCompleteQueueRun());
    const rows = queue.rows.map((row) => {
      if (row.type === 'finding' && row.id === 'M01') {
        const closedFlows = [{ flow: 'top10#1', report: 'trace-top10', outcome: 'The consumer checks.', from: [] }];
        return { ...row, item: { ...row.item, closedFlows } };
      }
      if (row.type === 'untraced-flow') {
        return {
          ...row,
          flow: { ...row.flow, closure: { report: 'trace-top10', outcome: 'The consumer is generated.' } },
        };
      }
      return row;
    });
    const flows = rows.filter((row) => row.type === 'untraced-flow');

    const flowTable = buildClassTable({ type: 'untraced-flow', rows: flows });

    expect(flowTable.rows[0]?.[flowTable.header.indexOf('Closing read')]).toBe('The consumer is generated.');
    const [m01] = listFindingRows(rows);
    if (m01 === undefined) throw new Error('the fixture has no finding');
    expect(listFindingFields(m01)).toContainEqual(['Closed traces', 'top10#1: The consumer checks.']);
  });

  it('leaves the closure fields and columns out of rows that have none', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const [m01] = listFindingRows(queue.rows);
    if (m01 === undefined) throw new Error('the fixture has no finding');
    const flows = queue.rows.filter((row) => row.type === 'untraced-flow');

    expect(listFindingFields(m01).map(([label]) => label)).not.toContain('Closed traces');
    expect(buildClassTable({ type: 'untraced-flow', rows: flows }).header).not.toContain('Closing read');
  });
});

describe('follow-ups in the view', () => {
  it('lists the rows that need an outcome first, then the rest, each group in finding order', () => {
    const view = buildQueueView(requeue(buildQueuedRetest({ recommendations: REJECTED_M07 })));

    expect(view.followUps.map(({ id }) => id)).toEqual(['M02', 'M01', 'M03']);
    expect(view.gaps).toEqual([]);
  });

  it("states a row's earlier finding, linked observation, allowed outcomes, and prefill", () => {
    const view = buildQueueView(requeue(buildQueuedRetest()));
    const m01 = view.followUps.find(({ id }) => id === 'M01');
    if (m01 === undefined) throw new Error('the view has no M01');

    expect(Object.fromEntries(listFollowUpFields(m01))).toEqual({
      'Earlier finding': 'The search term is concatenated into SQL.',
      Location: 'app/server.ts:10-12',
      'Status before this run': 'fixed',
      'Linked observation': 'M07, linked, confirmed by recommendation. Match reason: The owner check is missing again.',
      'Allowed outcomes': '`open`; `duplicate-of` when the flaw is that of M02, M03',
      'Prefilled outcome': '`open`: M07 confirms the flaw at this commit.',
    });
  });

  it("shows a row's earlier finding at the locations that the client was given", () => {
    const view = buildQueueView(requeue(buildQueuedRetest({ retest: { approved: { M03: M03_APPROVED } } })));
    const m03 = view.followUps.find(({ id }) => id === 'M03');
    if (m03 === undefined) throw new Error('the view has no M03');

    expect(Object.fromEntries(listFollowUpFields(m03))).toMatchObject({ Location: 'app/gone.ts:2-4; app/legacy.ts:8' });
    expect(locateRow(m03)).toBe('app/gone.ts:2-4 (+1)');
  });

  it('lists the gaps by the row that each names, and shows a recorded follow-up', () => {
    const runDir = buildQueuedRetest();
    appendRecords(runDir, [buildFollowUp({ finding: 'M03', outcome: 'not-retested', observation: null })], NOW);
    const view = buildQueueView(requeue(runDir));

    expect(view.gaps).toEqual([
      { row: 'M06', text: 'the observation has no ruling' },
      { row: 'M07', text: 'the observation has no ruling' },
      { row: 'M08', text: 'the observation has no ruling' },
      { row: 'M02', text: 'the earlier finding has no follow-up' },
    ]);
    const m03 = view.followUps.find(({ id }) => id === 'M03');
    expect(m03 === undefined ? undefined : Object.fromEntries(listFollowUpFields(m03))).toMatchObject({
      'Recorded follow-up': '`not-retested` by Reviewer: The flaw is still present.',
    });
  });
});

// region | Helpers

/** Reads and parses `queue.json` from a run directory. */
function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers

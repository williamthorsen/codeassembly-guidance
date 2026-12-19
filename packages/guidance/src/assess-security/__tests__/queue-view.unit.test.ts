import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildClassTable,
  buildQueueView,
  formatReplyGuide,
  formatTally,
  listEarlierFields,
  listFindingFields,
} from '../queue-view.ts';
import { QueueFileSchema } from '../schemas.ts';
import { addEarlierRow, EARLIER_ROW } from '../test-utils/add-earlier-row.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';

describe('buildQueueView', () => {
  it('lists the findings that need a ruling in row order, with their reasons', () => {
    const view = buildQueueView(readQueue(buildCompleteQueueRun()));

    expect(view.rulings.map(({ row, reasons }) => [row.id, reasons])).toEqual([
      ['M01', ['severity']],
      ['M02', ['challenged']],
      ['M03', ['severity']],
    ]);
    expect(view.sensitive.map(({ id }) => id)).toEqual(['C01']);
  });

  it("lists a retest's earlier findings apart from the rulings, with what the reviewer rechecks", () => {
    const view = buildQueueView(addEarlierRow(readQueue(buildCompleteQueueRun())));

    expect(view.earlier.map(({ id }) => id)).toEqual(['M09']);
    expect(view.rulings.map(({ row }) => row.id)).not.toContain('M09');
    expect(view.classes.flatMap(({ rows }) => rows).map(({ id }) => id)).not.toContain('M09');
    expect(listEarlierFields(EARLIER_ROW)).toEqual([
      ['Category', 'OWASP Top 10:2025 A01: Broken Access Control'],
      ['Earlier severity', 'high (L2×I3)'],
      ['Location at the earlier commit', 'app/admin.ts:12-18 (`abcdef012345`)'],
      ['File in this export', 'no'],
      ['Flaw', 'The admin route does not check the role.'],
      ['Fix', 'Check the role before the handler runs.'],
    ]);
    expect(formatReplyGuide(view)).toContain('Each earlier finding to recheck');
    expect(formatReplyGuide(buildQueueView(readQueue(buildCompleteQueueRun())))).not.toContain('earlier finding');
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
      { type: 'dismissed-lead', tally: '1: 1 without a recommendation', exceptions: ['semgrep-01'] },
      { type: 'untraced-flow', tally: '1: 1 without a recommendation', exceptions: ['U01'] },
      { type: 'coverage', tally: '1: 1 without a recommendation', exceptions: ['G01'] },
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

    expect(leads === undefined ? undefined : formatTally(leads)).toBe('3: 2 confirmed, 1 rejected');
    expect(leads?.exceptions.map(({ id }) => id)).toEqual(['a-01']);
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
    const findings = rows.filter((row) => row.type === 'finding');
    const flows = rows.filter((row) => row.type === 'untraced-flow');

    const findingTable = buildClassTable({ type: 'finding', rows: findings, tally: [], exceptions: [] });
    const flowTable = buildClassTable({ type: 'untraced-flow', rows: flows, tally: [], exceptions: [] });

    const closedColumn = findingTable.header.indexOf('Closed traces');
    expect(findingTable.rows.map((cells) => cells[closedColumn])).toEqual(['top10#1: The consumer checks.', '—', '—']);
    expect(flowTable.rows[0]?.[flowTable.header.indexOf('Closing read')]).toBe('The consumer is generated.');
    const [m01] = findings;
    if (m01?.type !== 'finding') throw new Error('the fixture has no finding');
    expect(listFindingFields(m01)).toContainEqual(['Closed traces', 'top10#1: The consumer checks.']);
  });

  it('leaves the closure columns out of tables whose rows have none', () => {
    const queue = readQueue(buildCompleteQueueRun());
    const findings = queue.rows.filter((row) => row.type === 'finding');

    expect(buildClassTable({ type: 'finding', rows: findings, tally: [], exceptions: [] }).header).not.toContain(
      'Closed traces',
    );
  });
});

// region | Helpers

/** Reads and parses `queue.json` from a run directory. */
function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers

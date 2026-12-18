import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildQueueView, formatTally } from '../queue-view.ts';
import { QueueFileSchema } from '../schemas.ts';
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

// region | Helpers

/** Reads and parses `queue.json` from a run directory. */
function readQueue(runDir: string): ReturnType<typeof QueueFileSchema.parse> {
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

// endregion | Helpers

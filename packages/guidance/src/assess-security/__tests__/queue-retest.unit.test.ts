import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { QueueFileSchema } from '../schemas.ts';
import { buildQueuedRetest } from '../test-utils/build-match-retest.ts';

describe('queue in a retest', () => {
  it("states each linked and carried row's earlier finding with its status before the run", () => {
    const runDir = buildQueuedRetest();

    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    const earlierOf = new Map(queue.rows.flatMap((row) => (row.type === 'finding' ? [[row.id, row.earlier]] : [])));
    expect(Object.fromEntries(earlierOf)).toEqual({
      M05: [],
      M06: [{ finding: 'M01', kind: 'link', status: 'fixed' }],
      M07: [{ finding: 'M02', kind: 'carried', status: 'not-retested' }],
    });
    expect(queue.rows.map(({ type }) => type)).not.toContain('earlier-finding');
    for (const file of ['queue.md', 'queue.html']) {
      const text = readFileSync(path.join(runDir, file), 'utf8');
      expect(text).toContain('M01 linked, fixed before this run');
      expect(text).toContain('M02 carried, not-retested before this run');
    }
  });
});

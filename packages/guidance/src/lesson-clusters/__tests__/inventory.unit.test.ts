import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { describe, expect, it } from 'vitest';

import { buildTestUlid, seedFeedbackStore } from '../../test-utils/seed-feedback-store.ts';
import { buildExcerpt, buildInventory, EXCERPT_LIMIT } from '../inventory.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const OPEN = buildTestUlid('A');
const NOT_FEEDBACK = buildTestUlid('B');
const TICKETED = buildTestUlid('C');
const OBSOLETE = buildTestUlid('D');
const REJECTED = buildTestUlid('E');
const DEFERRED = buildTestUlid('F');
const DEFERRED_THEN_TICKETED = buildTestUlid('G');
const TRIAGE_REF_UNTAGGED = buildTestUlid('H');

const TRIAGE_REF = '~/ai-artifacts/feedback-triage/20261001-120000Z_triage_feedback-triage.md';

describe.each(LAYOUTS)('buildInventory in a %s store', (layout) => {
  it('sorts feedback events into the pool and the deferred list, leaving out every other event', async () => {
    const { storePath } = await seedFeedbackStore({
      layout,
      events: [
        { id: OPEN, skill: 'create-pr', repo: 'o/r', impact: 'high', body: 'First paragraph.\n\nSecond.' },
        { id: NOT_FEEDBACK, tags: ['fix'] },
        { id: TICKETED, addressedBy: ['https://github.com/o/r/issues/1'] },
        { id: OBSOLETE, tags: ['feedback', 'obsolete'] },
        { id: REJECTED, tags: ['feedback', 'rejected'] },
        { id: DEFERRED, tags: ['feedback', 'deferred'], addressedBy: [TRIAGE_REF] },
        {
          id: DEFERRED_THEN_TICKETED,
          tags: ['feedback', 'deferred'],
          addressedBy: [TRIAGE_REF, 'https://github.com/o/r/issues/2'],
        },
        { id: TRIAGE_REF_UNTAGGED, addressedBy: [TRIAGE_REF] },
      ],
    });

    const inventory = await buildInventory({ storeName: 'fixture', storePath });

    expect(inventory.pool).toEqual([
      {
        id: OPEN,
        summary: `Summary of ${OPEN}`,
        skill: 'create-pr',
        repo: 'o/r',
        capturedAt: '2026-06-18T09:41:02Z',
        impact: 'high',
        excerpt: 'First paragraph.',
      },
    ]);
    expect(inventory.deferred.map((entry) => [entry.id, entry.deferredAt])).toEqual([
      [DEFERRED, '2026-10-01T12:00:00Z'],
    ]);
    expect(inventory.skipped).toEqual([]);
  });

  it('returns empty lists for a store without events', async () => {
    const { storePath } = await seedFeedbackStore({ layout, events: [] });
    await expect(buildInventory({ storeName: 'fixture', storePath })).resolves.toEqual({
      store: 'fixture',
      pool: [],
      deferred: [],
      skipped: [],
    });
  });
});

describe('buildInventory in a legacy store', () => {
  it('reports an event file that does not parse instead of failing', async () => {
    const { storePath } = await seedFeedbackStore({ layout: 'legacy', events: [] });
    const dir = join(storePath, 'content', 'events');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'broken.md'), '---\nrecordType: event\n---\n', 'utf8');

    const inventory = await buildInventory({ storeName: 'fixture', storePath });

    expect(inventory.pool).toEqual([]);
    expect(inventory.skipped).toHaveLength(1);
    expect(inventory.skipped[0]?.file).toBe(join(dir, 'broken.md'));
  });
});

describe(buildExcerpt, () => {
  it('collapses the first paragraph to one line', () => {
    expect(buildExcerpt('\nLine one\nline two.\n\nNext paragraph.')).toBe('Line one line two.');
  });

  it('cuts a long paragraph to the limit', () => {
    const excerpt = buildExcerpt('x'.repeat(EXCERPT_LIMIT + 50));
    expect(excerpt).toHaveLength(EXCERPT_LIMIT);
    expect(excerpt.endsWith('…')).toBe(true);
  });
});

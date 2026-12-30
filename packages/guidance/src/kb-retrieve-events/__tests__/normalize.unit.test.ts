import { join } from 'node:path';

import { parseNote } from '@williamthorsen/kb/frontmatter';
import type { KbObservation } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { type EventSearchHit, normalizeEvents } from '../normalize.ts';

// The event fixtures are stored with the shared search primitive.
const EVENTS = join(import.meta.dirname, '..', '..', 'kb-search', '__tests__', 'fixtures', 'events');

describe(normalizeEvents, () => {
  it('returns an event summary as the candidate display field', async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-a.md'))] });

    expect(candidates[0]?.summary).toBe('Noticed a flaky retry under fake timers');
  });

  it('copies captured-at and repo onto an event candidate', async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-a.md'))] });

    expect(candidates[0]?.capturedAt).toBe('2026-05-20T10:00:00Z');
    expect(candidates[0]?.repo).toBe('owner/repo-x');
  });

  it('stamps occurrences with the size of each repo recurrence group', async () => {
    const candidates = normalizeEvents({
      hits: [
        await hitFor(join(EVENTS, 'event-a.md')),
        await hitFor(join(EVENTS, 'event-b.md')),
        await hitFor(join(EVENTS, 'event-c.md')),
      ],
    });

    const bySummary = new Map(candidates.map((candidate) => [candidate.summary, candidate.occurrences]));
    // event-a and event-b share owner/repo-x (group size 2); event-c is alone in owner/repo-y.
    expect(bySummary.get('Noticed a flaky retry under fake timers')).toBe(2);
    expect(bySummary.get('Another observation in the same repo')).toBe(2);
    expect(bySummary.get('An event in a different repo')).toBe(1);
  });

  it('stamps a lone no-repo event with occurrences 1', async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-no-repo-a.md'))] });

    expect(candidates[0]?.repo).toBeUndefined();
    expect(candidates[0]?.occurrences).toBe(1);
  });

  it('groups two no-repo events into a shared empty-repo recurrence group', async () => {
    const candidates = normalizeEvents({
      hits: [await hitFor(join(EVENTS, 'event-no-repo-a.md')), await hitFor(join(EVENTS, 'event-no-repo-b.md'))],
    });

    const bySummary = new Map(candidates.map((candidate) => [candidate.summary, candidate.occurrences]));
    expect(bySummary.get('An observation captured outside a git remote')).toBe(2);
    expect(bySummary.get('Another observation captured outside a git remote')).toBe(2);
  });

  it("copies an event's addressed-by list alongside its recurrence signals", async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-addressed.md'))] });

    expect(candidates[0]).toMatchObject({
      capturedAt: '2026-05-23T10:00:00Z',
      repo: 'owner/repo-x',
      addressedBy: ['abc1234', 'owner/repo-x#42', 'https://example.com/fix'],
    });
  });

  it('copies a declared impact level onto an event candidate', async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-impact-high.md'))] });

    expect(candidates[0]?.impact).toBe('high');
  });

  it('omits impact when the event declares none', async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-a.md'))] });

    expect(candidates[0]?.impact).toBeUndefined();
  });

  it('omits an impact value outside the declared levels', async () => {
    const candidates = normalizeEvents({ hits: [await hitFor(join(EVENTS, 'event-impact-bad.md'))] });

    expect(candidates[0]?.summary).toBe('An event carrying an out-of-range impact value');
    expect(candidates[0]?.impact).toBeUndefined();
  });
});

describe('normalizeEvents for an observation record', () => {
  it('projects the record, reading the summary from its title and the capture time from its creation time', () => {
    const record: KbObservation = {
      recordType: 'observation',
      id: '01HZCEVENTAAAAAAAAAAAAAAAA',
      path: 'records/observations/01HZCEVENTAAAAAAAAAAAAAAAA.md',
      createdAt: '2026-04-10T12:00:00Z',
      title: 'A deploy stalled',
      cwd: '/work/app',
      tags: ['deploy'],
      addressedBy: ['#3'],
      impact: 'high',
      extra: { repo: 'owner/app' },
      body: 'The deploy stalled.\n',
    };
    const hit = { path: '/store/records/observations/x.md', kbName: 'store', kbPath: '/store', snippet: 'snippet' };

    expect(normalizeEvents({ hits: [{ hit, kind: 'observation', record }] })).toEqual([
      {
        path: hit.path,
        summary: 'A deploy stalled',
        capturedAt: '2026-04-10T12:00:00Z',
        occurrences: 1,
        tags: ['deploy'],
        snippet: 'snippet',
        kbName: 'store',
        repo: 'owner/app',
        addressedBy: ['#3'],
        impact: 'high',
      },
    ]);
  });
});

/** Builds an unlisted search hit for a fixture event by parsing it. */
async function hitFor(path: string): Promise<EventSearchHit> {
  return {
    hit: { path, kbName: 'events', kbPath: EVENTS, snippet: 'snippet text' },
    kind: 'unlisted',
    note: await parseNote({ path }),
  };
}

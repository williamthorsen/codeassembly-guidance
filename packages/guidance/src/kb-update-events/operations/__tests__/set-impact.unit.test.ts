import type { KbObservation } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { setImpact } from '../set-impact.ts';

/** Builds a minimal valid observation, overridable per test. */
function makeObservation(overrides: Partial<KbObservation> = {}): KbObservation {
  return {
    recordType: 'observation',
    id: '01HZCEVENTAAAAAAAAAAAAAAAA',
    path: 'content/events/01HZCEVENTAAAAAAAAAAAAAAAA.md',
    createdAt: '2026-06-18T09:41:02Z',
    session: 'session-abc',
    cwd: '/tmp/work',
    title: 'Noticed a thing',
    tags: [],
    addressedBy: [],
    extra: {},
    body: 'Body.',
    ...overrides,
  };
}

describe(setImpact, () => {
  it('sets the impact on an unrated event', () => {
    const result = setImpact(makeObservation(), 'high');
    expect(result.impact).toBe('high');
  });

  it('overwrites a prior impact', () => {
    const result = setImpact(makeObservation({ impact: 'low' }), 'critical');
    expect(result.impact).toBe('critical');
  });

  it('leaves tags, addressedBy, and extra unchanged', () => {
    const result = setImpact(
      makeObservation({ tags: ['fix'], addressedBy: ['#789'], extra: { repo: 'owner/name' } }),
      'medium',
    );
    expect(result.tags).toEqual(['fix']);
    expect(result.addressedBy).toEqual(['#789']);
    expect(result.extra).toEqual({ repo: 'owner/name' });
  });

  it('does not mutate the input record', () => {
    const input = makeObservation({ impact: 'low' });
    setImpact(input, 'high');
    expect(input.impact).toBe('low');
  });
});

import type { AliasMap } from '@williamthorsen/kb';
import type { KbObservation } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { retag } from '../retag.ts';

const noAliases: AliasMap = new Map();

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

describe(retag, () => {
  it('replaces the existing tag list', () => {
    const result = retag(makeObservation({ tags: ['old'] }), ['new', 'fresh'], noAliases);
    expect(result.tags).toEqual(['new', 'fresh']);
  });

  it('canonicalizes each tag through the alias map', () => {
    const aliases: AliasMap = new Map([['js', 'javascript']]);
    const result = retag(makeObservation(), ['js', 'react'], aliases);
    expect(result.tags).toEqual(['javascript', 'react']);
  });

  it('de-duplicates when canonicalization collapses aliases onto one canonical', () => {
    const aliases: AliasMap = new Map([
      ['js', 'javascript'],
      ['ecmascript', 'javascript'],
    ]);
    const result = retag(makeObservation(), ['js', 'ecmascript'], aliases);
    expect(result.tags).toEqual(['javascript']);
  });

  it('clears the tags when given an empty list', () => {
    const result = retag(makeObservation({ tags: ['old'] }), [], noAliases);
    expect(result.tags).toEqual([]);
  });

  it('leaves addressedBy and extra unchanged', () => {
    const result = retag(makeObservation({ addressedBy: ['#789'], extra: { repo: 'owner/name' } }), ['new'], noAliases);
    expect(result.addressedBy).toEqual(['#789']);
    expect(result.extra).toEqual({ repo: 'owner/name' });
  });

  it('does not mutate the input record', () => {
    const input = makeObservation({ tags: ['old'] });
    retag(input, ['new'], noAliases);
    expect(input.tags).toEqual(['old']);
  });
});

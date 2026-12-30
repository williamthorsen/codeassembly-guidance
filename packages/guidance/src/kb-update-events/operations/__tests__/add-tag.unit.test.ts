import type { AliasMap } from '@williamthorsen/kb';
import type { KbObservation } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { addTag } from '../add-tag.ts';

const noAliases: AliasMap = new Map();

describe(addTag, () => {
  it('appends new tags after the existing ones', () => {
    const result = addTag(makeObservation({ tags: ['fix'] }), ['obsolete', 'review'], noAliases);
    expect(result.tags).toEqual(['fix', 'obsolete', 'review']);
  });

  it('canonicalizes each added tag through the alias map', () => {
    const aliases: AliasMap = new Map([['js', 'javascript']]);
    const result = addTag(makeObservation({ tags: ['fix'] }), ['js'], aliases);
    expect(result.tags).toEqual(['fix', 'javascript']);
  });

  it('keeps an existing alias-form tag verbatim', () => {
    const aliases: AliasMap = new Map([['js', 'javascript']]);
    const result = addTag(makeObservation({ tags: ['js'] }), ['react'], aliases);
    expect(result.tags).toEqual(['js', 'react']);
  });

  it('drops duplicates among the added tags and against the existing ones', () => {
    const aliases: AliasMap = new Map([['js', 'javascript']]);
    const result = addTag(makeObservation({ tags: ['javascript'] }), ['js', 'react', 'react'], aliases);
    expect(result.tags).toEqual(['javascript', 'react']);
  });

  it('appends a new tag and keeps duplicated existing tags verbatim', () => {
    const result = addTag(makeObservation({ tags: ['fix', 'fix'] }), ['obsolete'], noAliases);
    expect(result.tags).toEqual(['fix', 'fix', 'obsolete']);
  });

  it('returns the input record itself when every added tag is already present', () => {
    const input = makeObservation({ tags: ['fix', 'obsolete'] });
    expect(addTag(input, ['obsolete'], noAliases)).toBe(input);
  });

  it('leaves addressedBy and extra unchanged', () => {
    const result = addTag(
      makeObservation({ addressedBy: ['#789'], extra: { repo: 'owner/name' } }),
      ['new'],
      noAliases,
    );
    expect(result.addressedBy).toEqual(['#789']);
    expect(result.extra).toEqual({ repo: 'owner/name' });
  });

  it('does not mutate the input record', () => {
    const input = makeObservation({ tags: ['old'] });
    addTag(input, ['new'], noAliases);
    expect(input.tags).toEqual(['old']);
  });
});

// region | Helpers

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

// endregion | Helpers

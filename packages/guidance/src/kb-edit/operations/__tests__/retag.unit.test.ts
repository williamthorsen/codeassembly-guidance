import type { AliasMap } from '@williamthorsen/kb';
import { describe, expect, it } from 'vitest';

import { retag } from '../retag.ts';

const NO_ALIASES: AliasMap = new Map();
const NODE_ALIASES: AliasMap = new Map([
  ['node.js', 'nodejs'],
  ['node', 'nodejs'],
]);

describe(retag, () => {
  it('returns only the change that replaces the tag list, leaving updatedAt alone', () => {
    const result = retag(['new', 'set'], NO_ALIASES);

    expect(result.changes).toEqual({ tags: ['new', 'set'] });
  });

  it('returns originalTags and canonicalTags for audit', () => {
    const result = retag(['node.js', 'react'], NODE_ALIASES);

    expect(result.originalTags).toEqual(['node.js', 'react']);
    expect(result.canonicalTags).toEqual(['nodejs', 'react']);
    expect(result.changes.tags).toEqual(['nodejs', 'react']);
  });

  it('dedupes after canonicalization in first-occurrence order', () => {
    // node.js and node both canonicalize to nodejs; the second occurrence is dropped.
    const result = retag(['node.js', 'react', 'node'], NODE_ALIASES);

    expect(result.canonicalTags).toEqual(['nodejs', 'react']);
  });

  it('accepts an empty list', () => {
    const result = retag([], NO_ALIASES);

    expect(result.changes.tags).toEqual([]);
    expect(result.canonicalTags).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';

import { buildStoredAssertion } from '../../test-utils/build-stored-assertion.ts';
import { addAddressedBy } from '../add-addressed-by.ts';

const NOW = new Date('2026-05-24T14:35:00Z');

describe(addAddressedBy, () => {
  it('adds to an empty addressedBy list and bumps updatedAt', () => {
    expect(addAddressedBy(buildStoredAssertion(), ['[[fix]]'], NOW)).toEqual({
      updatedAt: '2026-05-24T14:35:00Z',
      addressedBy: ['[[fix]]'],
    });
  });

  it('appends to existing entries, preserving order', () => {
    const changes = addAddressedBy(buildStoredAssertion({ addressedBy: ['#1'] }), ['#2'], NOW);

    expect(changes.addressedBy).toEqual(['#1', '#2']);
  });

  it('de-duplicates against existing entries in first-occurrence order', () => {
    const changes = addAddressedBy(buildStoredAssertion({ addressedBy: ['#1', '#2'] }), ['#2', '#3'], NOW);

    expect(changes.addressedBy).toEqual(['#1', '#2', '#3']);
  });

  it('de-duplicates references supplied in the same call', () => {
    const changes = addAddressedBy(buildStoredAssertion(), ['#1', '#1'], NOW);

    expect(changes.addressedBy).toEqual(['#1']);
  });
});

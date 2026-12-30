import { describe, expect, it } from 'vitest';

import { bumpUpdated } from '../bump-updated.ts';

describe(bumpUpdated, () => {
  it('returns only the change that sets updatedAt to now (UTC)', () => {
    expect(bumpUpdated(new Date('2026-05-24T14:35:00Z'))).toEqual({ updatedAt: '2026-05-24T14:35:00Z' });
  });
});

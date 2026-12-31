import { describe, expect, it } from 'vitest';

import { verify } from '../verify.ts';

describe(verify, () => {
  it('returns only the change that sets verifiedAt to now (UTC), leaving updatedAt alone', () => {
    expect(verify(new Date('2026-05-24T14:35:00Z'))).toEqual({ verifiedAt: '2026-05-24T14:35:00Z' });
  });
});

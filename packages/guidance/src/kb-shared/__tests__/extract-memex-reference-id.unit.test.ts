import { describe, expect, it } from 'vitest';

import { extractMemexReferenceId } from '../extract-memex-reference-id.ts';

const ULID = '01JZ8Q3V5K7M9N1P3R5T7W9Y2B';

describe(extractMemexReferenceId, () => {
  it.each([
    ['a bare ULID', ULID],
    ['a slugged reference', `some-slug--${ULID}`],
    ['a link', `[[some-slug--${ULID}]]`],
    ['a padded link', `  [[${ULID}]] `],
  ])('returns the ULID of %s', (_label, reference) => {
    expect(extractMemexReferenceId(reference)).toBe(ULID);
  });
});

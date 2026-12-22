import { describe, expect, it } from 'vitest';

import { ENTRY_ID, FINDING_ID } from '../schema-patterns.ts';

describe('ENTRY_ID', () => {
  it.each([
    ['RC01', true],
    ['RC-F01', false],
  ])('given %s, reports success as %s', (id, success) => {
    expect(ENTRY_ID.safeParse(id).success).toBe(success);
  });

  it('states the expected format when it refuses a finding ID', () => {
    expect(ENTRY_ID.safeParse('RC-F01').error?.issues[0]?.message).toBe('expected a lens entry ID such as RC01');
  });
});

describe('FINDING_ID', () => {
  it.each([
    ['RC-F03', true],
    ['RC03', false],
    ['RC-1-03', false],
  ])('given %s, reports success as %s', (id, success) => {
    expect(FINDING_ID.safeParse(id).success).toBe(success);
  });

  it('states the expected format when it refuses an entry ID', () => {
    expect(FINDING_ID.safeParse('RC03').error?.issues[0]?.message).toBe('expected a finding ID such as RC-F03');
  });
});

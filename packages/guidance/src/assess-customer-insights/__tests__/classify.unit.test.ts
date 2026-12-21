import { describe, expect, it } from 'vitest';

import { classifyColumns, type ColumnFacts, isTextType } from '../classify.ts';

describe(classifyColumns, () => {
  it.each([
    ['first_name', 'protected'],
    ['lastName', 'protected'],
    ['ip', 'protected'],
    ['zip', 'readable'],
    ['description', 'presence-only'],
    ['admin_notes', 'readable'],
    ['note', 'presence-only'],
  ])('matches name hints by whole token: %s is %s', (column, expected) => {
    expect(classifyOne(buildFacts({ column }))).toMatchObject({ class: expected });
  });

  it('marks a field protected when at least half of its scanned values match a class', () => {
    expect(classifyOne(buildFacts({ scanned: 10, matches: { phone: 5 } }))).toEqual(
      expect.objectContaining({ class: 'protected', reason: '50% of scanned values match phone' }),
    );
    expect(classifyOne(buildFacts({ scanned: 10, matches: { phone: 4 } }))).toMatchObject({ class: 'readable' });
  });

  it('marks a text field presence-only when at least 10% of its values are over 100 characters', () => {
    expect(classifyOne(buildFacts({ nonNull: 10, overLong: 1 }))).toMatchObject({
      class: 'presence-only',
      reason: '10% of values are over 100 characters',
    });
    expect(classifyOne(buildFacts({ nonNull: 11, overLong: 1 }))).toMatchObject({ class: 'readable' });
  });

  it('ranks protected over presence-only, and flags an identifier whatever its class', () => {
    expect(classifyOne(buildFacts({ column: 'contact_id', scanned: 4, matches: { email: 4 } }))).toMatchObject({
      class: 'protected',
      identifier: true,
    });
    expect(classifyOne(buildFacts({ column: 'note', type: 'jsonb', scanned: 2, matches: { email: 1 } }))).toMatchObject(
      { class: 'protected' },
    );
    expect(classifyOne(buildFacts({ type: 'bytea' }))).toMatchObject({
      class: 'presence-only',
      reason: 'binary field',
    });
  });

  it('chooses the user table that the most foreign keys reference', () => {
    const { keys } = classifyColumns({
      columns: [],
      primaryKeys: new Map([
        ['public.members', ['id']],
        ['auth.users', ['uid']],
        ['public.orgs', ['id', 'region']],
      ]),
      foreignKeys: [
        { table: 'public.a', column: 'user_id', references: { table: 'auth.users', column: 'uid' } },
        { table: 'public.b', column: 'user_id', references: { table: 'auth.users', column: 'uid' } },
        { table: 'public.c', column: 'member_id', references: { table: 'public.members', column: 'id' } },
      ],
      protectedFields: [],
    });

    expect(keys.user).toEqual({ table: 'auth.users', column: 'uid' });
    expect(keys.account).toBeNull();
    expect(keys.references).toHaveLength(2);
  });
});

describe(isTextType, () => {
  it.each([
    ['character varying(40)', true],
    ['public.citext', true],
    ['integer[]', true],
    ['unknown', true],
    ['timestamp with time zone', false],
    ['jsonb', false],
  ])('treats %s as text: %s', (type, expected) => {
    expect(isTextType(type)).toBe(expected);
  });
});

// region | Helpers

/** Returns facts for a text column that no rule marks, with overrides. */
function buildFacts(overrides: Partial<ColumnFacts> = {}): ColumnFacts {
  return {
    table: 'public.t',
    column: 'label',
    type: 'text',
    nonNull: 10,
    scanned: 10,
    matches: {},
    overLong: 0,
    ...overrides,
  };
}

/** Classifies one column without keys or protected fields. */
function classifyOne(facts: ColumnFacts) {
  return classifyColumns({ columns: [facts], primaryKeys: new Map(), foreignKeys: [], protectedFields: [] }).fields[0];
}

// endregion | Helpers

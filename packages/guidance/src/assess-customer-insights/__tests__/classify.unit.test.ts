import { describe, expect, it } from 'vitest';

import { classifyColumns, type ColumnFacts, isDateType, isTextType } from '../classify.ts';

describe(classifyColumns, () => {
  it.each([
    ['first_name', 'protected', 'name matches a personal-data hint (first_name)'],
    ['lastName', 'protected', 'name matches a personal-data hint (last_name)'],
    ['ip', 'protected', 'name matches a personal-data hint (ip)'],
    ['username', 'protected', 'name matches a personal-data hint (username)'],
    ['homephone', 'protected', 'name matches a personal-data hint (phone)'],
    ['home_addresses', 'protected', 'name matches a personal-data hint (address)'],
    ['born_on', 'protected', 'name matches a personal-data hint (born)'],
    ['webhookHash', 'protected', 'name matches a personal-data hint (hash)'],
    ['zip', 'protected', 'name matches a location hint (zip)'],
    ['postal_code', 'protected', 'name matches a location hint (postal)'],
    ['description', 'presence-only', 'name matches a free-text hint (description)'],
    ['admin_notes', 'presence-only', 'name matches a free-text hint (note)'],
    ['internal_memo', 'presence-only', 'name matches a free-text hint (memo)'],
    ['skip', 'readable', 'no rule marks it protected or presence-only'],
    ['template', 'readable', 'no rule marks it protected or presence-only'],
  ])('matches name hints by token: %s is %s', (column, expected, reason) => {
    expect(classifyOne(buildFacts({ column }))).toMatchObject({ class: expected, reason });
  });

  it.each([
    ['user_id', true],
    ['authuid', true],
    ['paid', false],
  ])('flags %s as an identifier: %s', (column, identifier) => {
    expect(classifyOne(buildFacts({ column }))).toMatchObject({ identifier });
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

  it('finds key tables named in the singular', () => {
    const { keys } = classifyColumns({
      columns: [],
      primaryKeys: new Map([
        ['app.User', ['id']],
        ['app.Organization', ['id']],
      ]),
      foreignKeys: [{ table: 'app.Note', column: 'authorId', references: { table: 'app.User', column: 'id' } }],
      protectedFields: [],
    });

    expect(keys).toEqual({
      user: { table: 'app.User', column: 'id' },
      account: { table: 'app.Organization', column: 'id' },
      references: [{ table: 'app.Note', column: 'authorId', key: 'user' }],
    });
  });
});

describe(isTextType, () => {
  it.each([
    ['character varying(40)', true],
    ['public.citext', true],
    ['integer[]', true],
    ['unknown', true],
    ['timestamp with time zone', false],
    ['timestamp(3) without time zone', false],
    ['numeric(10,2)', false],
    ['jsonb', false],
  ])('treats %s as text: %s', (type, expected) => {
    expect(isTextType(type)).toBe(expected);
  });
});

describe(isDateType, () => {
  it.each([
    ['date', true],
    ['timestamp(3) without time zone', true],
    ['timestamp(6) with time zone', true],
    ['time(3) without time zone', false],
    ['character varying(20)', false],
  ])('treats %s as a date: %s', (type, expected) => {
    expect(isDateType(type)).toBe(expected);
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

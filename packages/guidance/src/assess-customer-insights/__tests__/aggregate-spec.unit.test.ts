import { describe, expect, it } from 'vitest';

import { resolveAggregates } from '../aggregate-spec.ts';
import type { Aggregate, Classification } from '../dump-schemas.ts';
import type { FeatureArea } from '../schemas.ts';
import { buildCatalogClassification, buildCatalogProfile } from '../test-utils/aggregate-catalog.ts';
import {
  buildAggregate,
  buildAggregateCoverage,
  buildAggregatePlan,
  FEATURE_AREAS,
} from '../test-utils/aggregate-plan.ts';

const USERS_CREATED = { table: 'public.users', column: 'created_at' };
const MESSAGES = {
  table: 'public.messages',
  window: { field: { table: 'public.messages', column: 'sent_at' }, from: '2026-01-01', to: '2026-06-30' },
  keys: { user: { table: 'public.messages', column: 'sender_id' } },
} satisfies Partial<Aggregate>;
const PAYMENTS = {
  table: 'public.payments',
  window: { field: { table: 'public.payments', column: 'paid_at' }, from: '2026-01-01', to: '2026-06-30' },
} satisfies Partial<Aggregate>;
const PAYMENTS_TO_USERS: Aggregate['joins'][number] = {
  key: 'user',
  from: { table: 'public.payments', column: 'user_id' },
  to: { table: 'public.users', column: 'id' },
};

describe(resolveAggregates, () => {
  it('resolves a valid spec with each column in the mode that its use needs', () => {
    const [query] = resolve(
      buildAggregate({
        table: 'public.payments',
        joins: [PAYMENTS_TO_USERS],
        filters: [
          { field: { table: 'public.users', column: 'bio' }, op: 'present' },
          { field: { table: 'public.users', column: 'score' }, op: 'gte', value: 3 },
        ],
        groupBy: [
          { field: { table: 'public.users', column: 'plan' }, by: 'value' },
          { field: { table: 'public.payments', column: 'paid_at' }, by: 'month' },
        ],
        measures: [
          { name: 'payers', counts: 'users' },
          { name: 'paid', counts: 'amount', field: { table: 'public.payments', column: 'amount' }, currency: 'CAD' },
        ],
      }),
    );

    expect(query?.countColumns).toEqual({ user: { table: 'public.payments', column: 'user_id' } });
    expect(query?.filters.map((filter) => filter.mode)).toEqual(['length', 'real']);
    expect(query?.groups.map((group) => group.mode)).toEqual(['text', 'date']);
    expect(query?.loads.map((load) => `${load.table}.${load.column}:${load.mode}`).toSorted()).toEqual([
      'public.payments.amount:decimal',
      'public.payments.paid_at:date',
      'public.payments.user_id:text',
      'public.users.bio:length',
      'public.users.created_at:date',
      'public.users.id:text',
      'public.users.plan:text',
      'public.users.score:real',
    ]);
  });

  it('reaches a key through the base table without a join', () => {
    const [query] = resolve(buildAggregate());

    expect(query?.countColumns).toEqual({ user: { table: 'public.users', column: 'id' } });
  });

  it('reaches the account key through a membership join', () => {
    const [query] = resolve(
      buildAggregate({
        joins: [
          {
            key: 'user',
            from: { table: 'public.users', column: 'id' },
            to: { table: 'public.memberships', column: 'user_id' },
          },
        ],
        measures: [{ name: 'accounts', counts: 'customers' }],
      }),
    );

    expect(query?.countColumns).toEqual({
      user: { table: 'public.users', column: 'id' },
      account: { table: 'public.memberships', column: 'account_id' },
    });
  });

  it('resolves a table with two references to one key when keys names the column', () => {
    const [query] = resolve(
      buildAggregate({
        area: 'messaging',
        table: 'public.messages',
        window: { field: { table: 'public.messages', column: 'sent_at' }, from: '2026-01-01', to: '2026-06-30' },
        keys: { user: { table: 'public.messages', column: 'sender_id' } },
      }),
    );

    expect(query?.countColumns.user).toEqual({ table: 'public.messages', column: 'sender_id' });
  });

  it.each<[string, Aggregate, string]>([
    [
      'a table with two references to one key and no keys entry',
      buildAggregate({
        table: 'public.messages',
        window: { field: { table: 'public.messages', column: 'sent_at' }, from: '2026-01-01', to: '2026-06-30' },
      }),
      'ambiguous-key',
    ],
    [
      'a protected field in a filter',
      buildAggregate({ filters: [{ field: field('email'), op: 'present' }] }),
      'protected-field',
    ],
    [
      'a presence-only field compared by value',
      buildAggregate({ filters: [{ field: field('bio'), op: 'eq', value: 'x' }] }),
      'presence-only-field',
    ],
    [
      'a presence-only field grouped by value',
      buildAggregate({ groupBy: [{ field: field('bio'), by: 'value' }] }),
      'presence-only-field',
    ],
    [
      'an identifier filtered by a range',
      buildAggregate({ filters: [{ field: field('id'), op: 'lte', value: 5 }] }),
      'identifier-field',
    ],
    [
      'an identifier grouped by value',
      buildAggregate({ groupBy: [{ field: field('id'), by: 'value' }] }),
      'identifier-field',
    ],
    [
      'a field that the classification lacks',
      buildAggregate({ filters: [{ field: field('nope'), op: 'present' }] }),
      'unknown-field',
    ],
    [
      'a field on a table that the aggregate does not join',
      buildAggregate({ filters: [{ field: { table: 'public.accounts', column: 'tier' }, op: 'eq', value: 'gold' }] }),
      'unjoinable',
    ],
    [
      'a join on a column that is not a key column',
      buildAggregate({
        joins: [{ key: 'user', from: field('score'), to: { table: 'public.payments', column: 'user_id' } }],
      }),
      'unjoinable',
    ],
    [
      'a second join to a table that the aggregate already reaches',
      buildAggregate({
        joins: [
          { key: 'user', from: field('id'), to: { table: 'public.payments', column: 'user_id' } },
          { key: 'user', from: { table: 'public.payments', column: 'user_id' }, to: field('id') },
        ],
      }),
      'unjoinable',
    ],
    [
      'a join from a table that is not reached',
      buildAggregate({
        joins: [
          {
            key: 'account',
            from: { table: 'public.memberships', column: 'account_id' },
            to: { table: 'public.accounts', column: 'id' },
          },
        ],
      }),
      'unjoinable',
    ],
    [
      'a count of customers without an account key',
      buildAggregate({ measures: [{ name: 'a', counts: 'customers' }] }),
      'missing-key',
    ],
    [
      'a window on a text field',
      buildAggregate({ window: { field: field('plan'), from: null, to: '2026-06-30' } }),
      'invalid-field-type',
    ],
    [
      'a month group-by on a text field',
      buildAggregate({ groupBy: [{ field: field('plan'), by: 'month' }] }),
      'invalid-field-type',
    ],
    [
      'a number compared with a text field',
      buildAggregate({ filters: [{ field: field('plan'), op: 'eq', value: 3 }] }),
      'invalid-field-type',
    ],
    [
      'a sum on a money column',
      buildAggregate({
        table: 'public.payments',
        window: { field: { table: 'public.payments', column: 'paid_at' }, from: null, to: '2026-06-30' },
        measures: [
          { name: 'p', counts: 'amount', field: { table: 'public.payments', column: 'price' }, currency: 'CAD' },
        ],
      }),
      'invalid-field-type',
    ],
    [
      'a sum on a joined table',
      buildAggregate({
        joins: [{ key: 'user', from: field('id'), to: { table: 'public.payments', column: 'user_id' } }],
        measures: [
          { name: 'p', counts: 'amount', field: { table: 'public.payments', column: 'amount' }, currency: 'CAD' },
        ],
      }),
      'invalid-field-type',
    ],
  ])('refuses %s', (_label, aggregate, code) => {
    expect(() => resolve(aggregate)).toThrow(expect.objectContaining({ code }));
  });

  it('refuses a protected key column that only the count uses', () => {
    expect(() => resolve(buildAggregate(), { classification: withProtectedColumn('public.users', 'id') })).toThrow(
      expect.objectContaining({ code: 'protected-field' }),
    );
  });

  it('refuses an aggregate that reaches neither key', () => {
    const classification = buildCatalogClassification({
      keys: { user: null, account: { table: 'public.accounts', column: 'id' }, references: [] },
    });

    expect(() => resolve(buildAggregate(), { classification })).toThrow(
      expect.objectContaining({ code: 'missing-key' }),
    );
  });

  it('excludes test accounts on the account count column when the aggregate counts customers', () => {
    const [query] = resolve(
      buildAggregate({
        joins: [
          {
            key: 'user',
            from: { table: 'public.users', column: 'id' },
            to: { table: 'public.memberships', column: 'user_id' },
          },
        ],
        measures: [{ name: 'customers', counts: 'customers' }],
      }),
      { excludeTestAccounts: true },
    );

    expect(query?.exclusion).toEqual({
      via: 'account',
      column: { table: 'public.memberships', column: 'account_id' },
    });
  });

  it('excludes test accounts from a users-only aggregate through the table that maps users to accounts', () => {
    const [query] = resolve(buildAggregate({ ...PAYMENTS, measures: [{ name: 'payers', counts: 'users' }] }), {
      excludeTestAccounts: true,
    });

    expect(query?.exclusion).toEqual({
      via: 'user',
      column: { table: 'public.payments', column: 'user_id' },
      bridge: {
        user: { table: 'public.memberships', column: 'user_id' },
        account: { table: 'public.memberships', column: 'account_id' },
      },
    });
    expect(query?.loads).toEqual(
      expect.arrayContaining([
        { table: 'public.memberships', column: 'user_id', mode: 'text' },
        { table: 'public.memberships', column: 'account_id', mode: 'text' },
      ]),
    );
  });

  it('records no exclusion when the source declares no test accounts', () => {
    expect(resolve(buildAggregate())[0]?.exclusion).toBeUndefined();
  });

  it.each([
    ['no table', []],
    [
      'two tables',
      [{ table: 'public.accounts', column: 'tier', key: 'user' }] satisfies Classification['keys']['references'],
    ],
  ])('refuses a users-only aggregate when %s maps users to accounts', (_label, extra) => {
    const catalog = buildCatalogClassification();
    const references = catalog.keys.references.filter(
      (reference) => extra.length > 0 || reference.table !== 'public.memberships',
    );
    const classification = { ...catalog, keys: { ...catalog.keys, references: [...references, ...extra] } };

    expect(() =>
      resolve(buildAggregate({ ...PAYMENTS, measures: [{ name: 'payers', counts: 'users' }] }), {
        classification,
        excludeTestAccounts: true,
      }),
    ).toThrow(expect.objectContaining({ code: 'unjoinable', message: expect.stringContaining('AC-1-01') }));
  });

  it('refuses a plan of another source', () => {
    expect(() =>
      resolveAggregates({
        plan: buildAggregatePlan(),
        source: 'other',
        classification: buildCatalogClassification(),
        profile: buildCatalogProfile(),
        coverage: buildAggregateCoverage(),
        featureAreas: FEATURE_AREAS,
        excludeTestAccounts: false,
      }),
    ).toThrow(expect.objectContaining({ code: 'source-mismatch' }));
  });

  it('resolves an aggregate with a null area that reads only tables outside every area', () => {
    expect(resolve(buildAggregate({ area: null }))).toHaveLength(1);
  });

  it('resolves an aggregate that names the area of a table that it joins', () => {
    const joinsMessages = buildAggregate({
      area: 'messaging',
      joins: [{ key: 'user', from: field('id'), to: { table: 'public.messages', column: 'sender_id' } }],
    });

    expect(resolve(joinsMessages)).toHaveLength(1);
  });

  it('resolves an aggregate that does not answer a lens entry without consulting the coverage', () => {
    expect(resolve(buildAggregate({ id: 'SRC-1-01', entry: null }), { coverage: [] })).toHaveLength(1);
  });

  it.each<[string, Aggregate, string]>([
    [
      'a null area on an aggregate that reads a table of an area',
      buildAggregate({ ...MESSAGES, area: null }),
      'it reads a table of the feature area messaging, but its area is null',
    ],
    [
      'an area whose tables the aggregate does not read',
      buildAggregate({ area: 'messaging' }),
      'it names the area messaging, but reads none of its tables',
    ],
  ])('refuses %s as area-mismatch', (_label, aggregate, message) => {
    expect(() => resolve(aggregate)).toThrow(
      expect.objectContaining({ code: 'area-mismatch', message: `AC-1-01: ${message}` }),
    );
  });

  it('refuses an area that is not a feature area', () => {
    expect(() => resolve(buildAggregate({ area: 'billing' }))).toThrow(
      expect.objectContaining({ code: 'unknown-area', message: expect.stringMatching(/^AC-1-01: /) }),
    );
  });

  it.each<[string, FeatureArea[]]>([
    ['no feature area', []],
    ['feature areas without a table', [{ id: 'messaging', name: 'Messaging', tables: [] }]],
  ])('refuses every plan when the inputs list %s', (_label, featureAreas) => {
    expect(() => resolve(buildAggregate(), { featureAreas })).toThrow(
      expect.objectContaining({ code: 'missing-feature-areas', message: expect.stringMatching(/^AC-1-01: /) }),
    );
  });

  it('refuses a feature area that lists a table which the profile does not contain', () => {
    const featureAreas = [...FEATURE_AREAS, { id: 'billing', name: 'Billing', tables: ['public.invoices'] }];

    expect(() => resolve(buildAggregate(), { featureAreas })).toThrow(
      expect.objectContaining({ code: 'unknown-area-table', message: expect.stringContaining('public.invoices') }),
    );
  });

  it.each<[string, Aggregate, ReturnType<typeof buildAggregateCoverage>, string]>([
    [
      'an entry that the coverage does not contain',
      buildAggregate({ id: 'FA-1-01', entry: 'FA01' }),
      buildAggregateCoverage(),
      "the run's lenses do not contain the entry",
    ],
    [
      "an ID that does not start with the entry's prefix",
      buildAggregate({ id: 'RC-1-01' }),
      buildAggregateCoverage(),
      "the question's ID does not start with the entry's prefix AC",
    ],
    [
      'an entry that the coverage does not route to the source',
      buildAggregate(),
      buildAggregateCoverage({ relay: ['app-dump'], file: [] }),
      "the entry's domains (application) do not include the domain of app-dump",
    ],
  ])('refuses %s as misrouted-entry', (_label, aggregate, coverage, reason) => {
    expect(() => resolve(aggregate, { coverage })).toThrow(
      expect.objectContaining({ code: 'misrouted-entry', message: `${aggregate.id}: ${aggregate.entry}: ${reason}` }),
    );
  });

  it('names the aggregate in a refusal', () => {
    expect(() => resolve(buildAggregate({ filters: [{ field: field('email'), op: 'present' }] }))).toThrow(
      /^AC-1-01: .*public\.users\.email/,
    );
  });
});

// region | Helpers

/** Returns a reference to a column of `public.users`. */
function field(column: string): { table: string; column: string } {
  return column === 'created_at' ? USERS_CREATED : { table: 'public.users', column };
}

/** Resolves one aggregate against the test catalog, its feature areas, and a coverage that routes `AC01` to it. */
function resolve(
  aggregate: Aggregate,
  overrides: Partial<
    Pick<
      Parameters<typeof resolveAggregates>[0],
      'classification' | 'coverage' | 'excludeTestAccounts' | 'featureAreas'
    >
  > = {},
) {
  return resolveAggregates({
    plan: buildAggregatePlan([aggregate]),
    source: 'app-dump',
    classification: buildCatalogClassification(),
    profile: buildCatalogProfile(),
    coverage: buildAggregateCoverage(),
    featureAreas: FEATURE_AREAS,
    excludeTestAccounts: false,
    ...overrides,
  });
}

/** Returns the test catalog's classification with one column protected. */
function withProtectedColumn(table: string, column: string): Classification {
  const classification = buildCatalogClassification();
  return {
    ...classification,
    fields: classification.fields.map((entry) =>
      entry.table === table && entry.column === column ? { ...entry, class: 'protected' } : entry,
    ),
  };
}

// endregion | Helpers

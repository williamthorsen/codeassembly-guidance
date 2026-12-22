import { describe, expect, it } from 'vitest';

import { AggregatePlanSchema } from '../dump-schemas.ts';
import { buildAggregate, buildAggregatePlan } from '../test-utils/aggregate-plan.ts';

describe('AggregatePlanSchema', () => {
  it('accepts a plan with joins, filters of each shape, group-bys, and both kinds of measure', () => {
    const plan = buildAggregatePlan([
      buildAggregate({
        window: { field: { table: 'public.users', column: 'created_at' }, from: null, to: '2026-06-30' },
        table: 'public.memberships',
        joins: [
          {
            key: 'user',
            from: { table: 'public.memberships', column: 'user_id' },
            to: { table: 'public.users', column: 'id' },
          },
        ],
        keys: { user: { table: 'public.memberships', column: 'user_id' } },
        filters: [
          { field: { table: 'public.memberships', column: 'role' }, op: 'eq', value: 'owner' },
          { field: { table: 'public.memberships', column: 'role' }, op: 'in', value: ['owner', 'admin'] },
          { field: { table: 'public.users', column: 'bio' }, op: 'present' },
          { field: { table: 'public.users', column: 'bio' }, op: 'length-gte', value: 20 },
        ],
        groupBy: [{ field: { table: 'public.users', column: 'created_at' }, by: 'month' }],
        measures: [
          { name: 'members', counts: 'users' },
          { name: 'paid', counts: 'amount', field: { table: 'public.memberships', column: 'fee' }, currency: 'CAD' },
        ],
      }),
    ]);

    expect(AggregatePlanSchema.safeParse(plan).success).toBe(true);
  });

  it('defaults keys to an empty object', () => {
    const { keys: _keys, ...aggregate } = buildAggregate();

    expect(AggregatePlanSchema.parse({ source: 'app-dump', aggregates: [aggregate] }).aggregates[0]?.keys).toEqual({});
  });

  it.each([
    ['two aggregates that share an ID', buildAggregatePlan([buildAggregate(), buildAggregate()])],
    [
      'two measures that share a name',
      buildAggregatePlan([
        buildAggregate({
          measures: [
            { name: 'n', counts: 'users' },
            { name: 'n', counts: 'customers' },
          ],
        }),
      ]),
    ],
    [
      'a window that starts after it ends',
      buildAggregatePlan([
        buildAggregate({
          window: { field: { table: 'public.users', column: 'created_at' }, from: '2026-07-01', to: '2026-06-30' },
        }),
      ]),
    ],
    ['an aggregate without a measure', buildAggregatePlan([buildAggregate({ measures: [] })])],
    ['a plan without an aggregate', buildAggregatePlan([])],
    ['an area that is not a slug', buildAggregatePlan([buildAggregate({ area: 'Onboarding' })])],
    [
      'an amount without a currency',
      {
        source: 'app-dump',
        aggregates: [
          { ...buildAggregate(), measures: [{ name: 'paid', counts: 'amount', field: { table: 't', column: 'c' } }] },
        ],
      },
    ],
    [
      'an empty in-list',
      {
        source: 'app-dump',
        aggregates: [{ ...buildAggregate(), filters: [{ field: { table: 't', column: 'c' }, op: 'in', value: [] }] }],
      },
    ],
    [
      'a negative length',
      {
        source: 'app-dump',
        aggregates: [
          { ...buildAggregate(), filters: [{ field: { table: 't', column: 'c' }, op: 'length-lt', value: -1 }] },
        ],
      },
    ],
    [
      'a value on a presence filter',
      {
        source: 'app-dump',
        aggregates: [
          { ...buildAggregate(), filters: [{ field: { table: 't', column: 'c' }, op: 'present', value: 1 }] },
        ],
      },
    ],
  ])('refuses %s', (_label, plan) => {
    expect(AggregatePlanSchema.safeParse(plan).success).toBe(false);
  });
});

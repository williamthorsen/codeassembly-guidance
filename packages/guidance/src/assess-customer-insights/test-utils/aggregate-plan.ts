import type { Aggregate, AggregatePlan } from '../dump-schemas.ts';

/** Returns an aggregate that counts the users of `public.users` created in the first half of 2026. */
export function buildAggregate(overrides: Partial<Aggregate> = {}): Aggregate {
  return {
    id: 'AC-1-01',
    lens: 'Activation',
    entry: 'AC01',
    area: 'onboarding',
    text: 'How many users signed up?',
    window: { field: { table: 'public.users', column: 'created_at' }, from: '2026-01-01', to: '2026-06-30' },
    table: 'public.users',
    joins: [],
    keys: {},
    filters: [],
    groupBy: [],
    measures: [{ name: 'signed-up', counts: 'users' }],
    ...overrides,
  };
}

/** Returns a plan of the source `app-dump` with the given aggregates, or one default aggregate. */
export function buildAggregatePlan(aggregates: Aggregate[] = [buildAggregate()]): AggregatePlan {
  return { source: 'app-dump', aggregates };
}

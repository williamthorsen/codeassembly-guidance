import type { CoverageEntry } from '../coverage.ts';
import type { Aggregate, AggregatePlan } from '../dump-schemas.ts';
import type { FeatureArea } from '../schemas.ts';

/** The feature areas of the test catalog: Messaging, recorded by `public.messages`. */
export const FEATURE_AREAS: readonly FeatureArea[] = [
  { id: 'messaging', name: 'Messaging', tables: ['public.messages'] },
];

/** Returns an aggregate that counts the users of `public.users` created in the first half of 2026. */
export function buildAggregate(overrides: Partial<Aggregate> = {}): Aggregate {
  return {
    id: 'AC-1-01',
    lens: 'Activation',
    entry: 'AC01',
    area: null,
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

/** Returns a coverage that routes the entry `AC01` to the file source `app-dump`. */
export function buildAggregateCoverage(overrides: Partial<CoverageEntry> = {}): CoverageEntry[] {
  return [
    {
      id: 'AC01',
      lens: 'Activation',
      name: 'Signups',
      domains: ['application'],
      relay: [],
      file: ['app-dump'],
      setAside: [],
      ...overrides,
    },
  ];
}

/** Returns a plan of the source `app-dump` with the given aggregates, or one default aggregate. */
export function buildAggregatePlan(aggregates: Aggregate[] = [buildAggregate()]): AggregatePlan {
  return { source: 'app-dump', aggregates };
}

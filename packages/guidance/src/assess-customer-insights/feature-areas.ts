/** Checks an aggregate plan against the run's feature areas, which the developer confirms at stage 0. */
import { CommandError } from '../assess-security/command-error.ts';
import type { Aggregate, AggregatePlan, Profile } from './dump-schemas.ts';
import type { FeatureArea } from './schemas.ts';

/**
 * Refuses an aggregate whose area breaks the area rule: An aggregate that reads a table of a feature area names an area
 * whose tables include one that it reads, and any other aggregate has a null area. It reads its base table and the
 * tables that it joins.
 */
export function checkArea(aggregate: Aggregate, featureAreas: readonly FeatureArea[]): void {
  const read = new Set([aggregate.table, ...aggregate.joins.flatMap((join) => [join.from.table, join.to.table])]);
  const readAreas = featureAreas.filter((area) => area.tables.some((table) => read.has(table))).map((area) => area.id);
  const named = aggregate.area;
  if (named !== null && featureAreas.every((area) => area.id !== named)) {
    throw new CommandError('unknown-area', `${aggregate.id}: the area ${named} is not a feature area of inputs.md`);
  }
  if (named === null && readAreas.length > 0) {
    throw new CommandError(
      'area-mismatch',
      `${aggregate.id}: it reads a table of the feature area ${readAreas.join(' or ')}, but its area is null`,
    );
  }
  if (named !== null && !readAreas.includes(named)) {
    throw new CommandError(
      'area-mismatch',
      `${aggregate.id}: it names the area ${named}, but reads none of its tables`,
    );
  }
}

/**
 * Refuses a plan when no feature area lists a table, which leaves the area rule unchecked, and an area that lists a
 * table which the profile does not contain.
 */
export function checkFeatureAreas(plan: AggregatePlan, featureAreas: readonly FeatureArea[], profile: Profile): void {
  if (featureAreas.every((area) => area.tables.length === 0)) {
    const ids = plan.aggregates.map((aggregate) => aggregate.id).join(', ');
    throw new CommandError(
      'missing-feature-areas',
      `${ids}: inputs.md does not list a feature area with a table; settle the feature areas at stage 0`,
    );
  }
  const tables = new Set(profile.tables.map((table) => table.table));
  for (const area of featureAreas) {
    const unknown = area.tables.find((table) => !tables.has(table));
    if (unknown !== undefined) {
      throw new CommandError(
        'unknown-area-table',
        `the feature area ${area.id} lists the table ${unknown}, which the profile does not contain`,
      );
    }
  }
}

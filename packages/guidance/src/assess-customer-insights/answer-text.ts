/** Composes the text of an aggregate's answer: its definitions, its filters, and the figure-name slug of each group. */
import type { KeyKind, ResolvedQuery } from './aggregate-spec.ts';
import type { FieldReference } from './dump-schemas.ts';

/** The SQL operator of each filter that compares a value or a length. */
export const OPERATORS: Readonly<
  Record<'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'length-lt' | 'length-gte', string>
> = {
  eq: '=',
  ne: '<>',
  lt: '<',
  lte: '<=',
  gt: '>',
  gte: '>=',
  'length-lt': '<',
  'length-gte': '>=',
};

/** One group of a query: the raw value of each group-by, and the distinct count of each key. */
export interface GroupRow {
  values: ReadonlyArray<string | number | null>;
  counts: Partial<Record<KeyKind, number>>;
}

/** Assigns each kept group a figure-name slug, suffixing a slug that an earlier group in raw-value order took. */
export function assignSlugs(groups: readonly GroupRow[], query: ResolvedQuery): string[] {
  const used = new Set<string>();
  return groups.map((group) => {
    const base = group.values.map((value, index) => slugify(value, query.groups[index]?.by ?? 'value')).join('-');
    let slug = base;
    for (let suffix = 2; used.has(slug); suffix += 1) slug = `${base}-${suffix}`;
    used.add(slug);
    return slug;
  });
}

/** States the base table, the joins, the measures, the cell size, the suppression, and each figure's group values. */
export function describeDefinitions(
  query: ResolvedQuery,
  facts: {
    keys: readonly KeyKind[];
    minCellSize: number;
    suppressed: number;
    kept: readonly GroupRow[];
    slugs: readonly string[];
  },
): string {
  const { aggregate } = query;
  const sentences = [`Rows of ${aggregate.table}.`];
  for (const join of aggregate.joins) {
    sentences.push(`Inner join to ${join.to.table} on ${render(join.from)} = ${render(join.to)} (${join.key} key).`);
  }
  for (const measure of aggregate.measures) {
    if (measure.counts === 'amount') {
      sentences.push(
        `${measure.name}: the sum of ${render(measure.field)} in ${measure.currency}, over distinct rows of ${aggregate.table}.`,
      );
    } else {
      const key = measure.counts === 'users' ? 'user' : 'account';
      const countColumn = query.countColumns[key];
      sentences.push(
        `${measure.name}: distinct ${countColumn === undefined ? key : render(countColumn)} (${measure.counts}).`,
      );
    }
  }
  const counted = facts.keys.map((key) => (key === 'user' ? 'users' : 'accounts')).join(' or ');
  sentences.push(
    `A group with fewer than ${facts.minCellSize} distinct ${counted} is suppressed; ${facts.suppressed} ${facts.suppressed === 1 ? 'group was' : 'groups were'} suppressed.`,
  );
  if (query.groups.length > 0 && facts.kept.length > 0) {
    const fields = query.groups.map((group) => `${render(group.field)} (${group.by})`).join(', ');
    const mapping = facts.kept.map((group, index) => {
      const values = group.values.map((value, position) =>
        describeGroupValue(value, query.groups[position]?.by ?? 'value'),
      );
      return `${facts.slugs[index] ?? ''} = ${values.join(', ')}`;
    });
    sentences.push(`Groups by ${fields}: ${mapping.join('; ')}.`);
  }
  return sentences.join(' ');
}

/** States each filter, with the values of a value filter, which only a readable field has. */
export function describeFilters(query: ResolvedQuery): string {
  if (query.filters.length === 0) return 'None besides the window.';
  return query.filters
    .map((filter) => {
      const field = render(filter.field);
      switch (filter.op) {
        case 'present':
          return `${field} has a value`;
        case 'absent':
          return `${field} has no value`;
        case 'length-lt':
          return `${field} is shorter than ${filter.value} characters`;
        case 'length-gte':
          return `${field} is at least ${filter.value} characters long`;
        case 'in':
          return `${field} is one of ${filter.value.map((value) => JSON.stringify(value)).join(', ')}`;
        default:
          return `${field} ${OPERATORS[filter.op]} ${JSON.stringify(filter.value)}`;
      }
    })
    .join('; ')
    .concat('.');
}

// region | Helpers

/** States one group value as the figure-name mapping shows it. */
function describeGroupValue(value: string | number | null, by: string): string {
  if (by === 'presence') return value === 1 ? 'present' : 'absent';
  return value === null ? 'null' : JSON.stringify(value);
}

/** Renders a field as `table.column`. */
export function render(field: FieldReference): string {
  return `${field.table}.${field.column}`;
}

/** Returns a figure-name slug for one group value. */
function slugify(value: string | number | null, by: string): string {
  if (by === 'presence') return value === 1 ? 'present' : 'absent';
  if (value === null) return 'null';
  const slug = String(value)
    .normalize('NFKD')
    .replaceAll(/[\u{300}-\u{36F}]/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
  return slug === '' ? 'value' : slug;
}

// endregion | Helpers

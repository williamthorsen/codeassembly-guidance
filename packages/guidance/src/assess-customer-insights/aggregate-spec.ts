/**
 * Resolves an aggregate plan against a dump source's confirmed classification and profile, the run's coverage, and its
 * feature areas, refusing every spec that would read a field in a way that its class forbids, answer an entry that the
 * coverage does not route to the source, or name the wrong feature area, before any row of the dump is read.
 */
import { CommandError } from '../assess-security/command-error.ts';
import { listKeyColumns } from './classification.ts';
import { getBaseType, isDateType } from './classify.ts';
import { type CoverageEntry, findMisrouting } from './coverage.ts';
import type {
  Aggregate,
  AggregatePlan,
  Classification,
  ClassifiedField,
  FieldReference,
  Filter,
  GroupMode,
  Measure,
  Profile,
} from './dump-schemas.ts';
import { checkArea, checkFeatureAreas } from './feature-areas.ts';
import type { FeatureArea } from './schemas.ts';

/** The join keys of a classification. */
export type KeyKind = 'user' | 'account';

/**
 * How the loader stores a column: its value as text, as a number, or as normalized ISO date text, its length, or its
 * exact decimal text.
 */
export type LoadMode = 'text' | 'real' | 'date' | 'length' | 'decimal';

/** One column that a query reads, in the mode that its use needs. */
export interface LoadColumn {
  table: string;
  column: string;
  mode: LoadMode;
}

/** A filter with the load mode of the column that it reads. */
export type ResolvedFilter = Filter & { mode: LoadMode };

/** A group-by with the load mode of the column that it reads. */
export interface ResolvedGroup {
  field: FieldReference;
  by: GroupMode;
  mode: LoadMode;
}

/**
 * The column on which a query excludes test accounts: an account key column, or a user key column whose users the
 * bridge table maps to their accounts.
 */
export type ResolvedExclusion =
  | { via: 'account'; column: FieldReference }
  | { via: 'user'; column: FieldReference; bridge: { user: FieldReference; account: FieldReference } };

/**
 * An aggregate whose every field is checked, with the column that counts each key that it reaches, and the column on
 * which it excludes test accounts when the source declares markers.
 */
export interface ResolvedQuery {
  aggregate: Aggregate;
  countColumns: Partial<Record<KeyKind, FieldReference>>;
  exclusion?: ResolvedExclusion;
  filters: ResolvedFilter[];
  groups: ResolvedGroup[];
  loads: LoadColumn[];
}

/** Returns whether a column type holds numbers that a sum or a numeric comparison may read. */
export function isNumericType(type: string): boolean {
  return NUMERIC_TYPES.has(getBaseType(type));
}

/**
 * Resolves each aggregate of a plan, refusing the first rule that a spec breaks. When `excludeTestAccounts` is set,
 * each query also records the column on which it excludes test accounts, and a query that cannot reach an account is
 * refused.
 */
export function resolveAggregates(input: {
  plan: AggregatePlan;
  source: string;
  classification: Classification;
  profile: Profile;
  coverage: readonly CoverageEntry[];
  featureAreas: readonly FeatureArea[];
  excludeTestAccounts: boolean;
}): ResolvedQuery[] {
  if (input.plan.source !== input.source) {
    throw new CommandError(
      'source-mismatch',
      `the plan names the source "${input.plan.source}", not "${input.source}"`,
    );
  }
  checkFeatureAreas(input.plan, input.featureAreas, input.profile);
  const catalog = buildCatalog(input.classification, input.profile);
  const entries = new Map(input.coverage.map((entry) => [entry.id, entry]));
  return input.plan.aggregates.map((aggregate) => {
    if (aggregate.entry !== null) {
      const reason = findMisrouting({
        id: aggregate.id,
        entry: entries.get(aggregate.entry),
        source: input.source,
        routed: (entry) => entry.file,
      });
      if (reason !== null) throw new CommandError('misrouted-entry', `${aggregate.id}: ${aggregate.entry}: ${reason}`);
    }
    const resolver = new AggregateResolver(aggregate, catalog);
    const query = resolver.resolve();
    checkArea(aggregate, input.featureAreas);
    return input.excludeTestAccounts ? resolver.addExclusion(query) : query;
  });
}

// region | Helpers

/** What the resolver knows about one column: its class, whether it is an identifier, and its type. */
interface CatalogField {
  field: ClassifiedField;
  type: string;
}

/** The classified columns of a dump, its tables, and its confirmed keys. */
interface Catalog {
  fields: ReadonlyMap<string, CatalogField>;
  tables: ReadonlySet<string>;
  keys: Classification['keys'];
}

const NUMERIC_TYPES = new Set([
  'bigint',
  'bigserial',
  'double precision',
  'int',
  'integer',
  'numeric',
  'real',
  'serial',
  'smallint',
]);

/** Checks one aggregate's fields against the catalog, collecting the columns that it reads. */
class AggregateResolver {
  private readonly loads = new Map<string, LoadColumn>();
  private readonly reached: string[];

  constructor(
    private readonly aggregate: Aggregate,
    private readonly catalog: Catalog,
  ) {
    this.reached = [aggregate.table];
  }

  /**
   * Returns the query with the column on which it excludes test accounts: its account count column, or else its user
   * count column through the bridge, whose two columns it loads. A query without a bridge to an account is refused.
   */
  addExclusion(query: ResolvedQuery): ResolvedQuery {
    const { account, user } = query.countColumns;
    if (account !== undefined) return { ...query, exclusion: { via: 'account', column: account } };
    const bridge = findBridge(this.catalog.keys);
    if (user === undefined || bridge === undefined) {
      this.refuse(
        'unjoinable',
        'test accounts are declared, and it reaches neither an account key nor a single table that maps users to accounts',
      );
    }
    this.addLoad(bridge.user, 'text');
    this.addLoad(bridge.account, 'text');
    return { ...query, exclusion: { via: 'user', column: user, bridge }, loads: this.loads.values().toArray() };
  }

  /** Returns the resolved query, or throws the refusal of the first rule that the spec breaks. */
  resolve(): ResolvedQuery {
    const { aggregate } = this;
    if (!this.catalog.tables.has(aggregate.table)) {
      this.refuse('unknown-field', `the table ${aggregate.table} is not in the classification`);
    }
    for (const join of aggregate.joins) this.resolveJoin(join);
    this.read(aggregate.window.field, 'the window', 'date');
    this.requireDate(aggregate.window.field, 'the window');
    const filters = aggregate.filters.map((filter) => this.resolveFilter(filter));
    const groups = aggregate.groupBy.map((group) => this.resolveGroup(group));
    for (const measure of aggregate.measures) this.resolveMeasure(measure);
    const countColumns = this.resolveCountColumns();
    for (const measure of aggregate.measures) {
      const key = measure.counts === 'users' ? 'user' : measure.counts === 'customers' ? 'account' : undefined;
      if (key !== undefined && countColumns[key] === undefined) {
        this.refuse(
          'missing-key',
          `the measure ${measure.name} counts ${measure.counts}, but it reaches no ${key} key`,
        );
      }
    }
    if (countColumns.user === undefined && countColumns.account === undefined) {
      this.refuse('missing-key', 'it reaches neither the user key nor the account key, so its cell size is unknown');
    }
    return { aggregate, countColumns, filters, groups, loads: this.loads.values().toArray() };
  }

  /** Adds a column to the loads in one mode. */
  private addLoad(field: FieldReference, mode: LoadMode): void {
    this.loads.set(`${field.table}\t${field.column}\t${mode}`, { ...field, mode });
  }

  /** Returns the confirmed columns of a table that hold a key. */
  private listKeyColumns(table: string, key: KeyKind): FieldReference[] {
    return listKeyColumns(this.catalog.keys, table, key);
  }

  /** Looks up a field on a reached table, refusing an unknown, an unreached, or a protected one. */
  private lookUp(field: FieldReference, use: string): CatalogField {
    const known = this.catalog.fields.get(toKey(field));
    if (known === undefined) this.refuse('unknown-field', `${use} reads ${render(field)}, which is not classified`);
    if (!this.reached.includes(field.table)) {
      this.refuse('unjoinable', `${use} reads ${render(field)}, on a table that the aggregate does not join`);
    }
    if (known.field.class === 'protected') {
      this.refuse('protected-field', `${use} reads ${render(field)}, which is protected`);
    }
    return known;
  }

  /** Reads a field by its value, refusing a presence-only one, and loads it in a mode. */
  private read(field: FieldReference, use: string, mode: LoadMode): CatalogField {
    const known = this.lookUp(field, use);
    if (known.field.class === 'presence-only') {
      this.refuse('presence-only-field', `${use} reads ${render(field)} by value, which is presence-only`);
    }
    this.addLoad(field, mode);
    return known;
  }

  /** Throws a refusal that names the aggregate. */
  private refuse(code: string, message: string): never {
    throw new CommandError(code, `${this.aggregate.id}: ${message}`);
  }

  /** Throws unless a field is a value field, which an identifier is not. */
  private refuseIdentifier(known: CatalogField, use: string): void {
    if (known.field.identifier) {
      this.refuse('identifier-field', `${use} reads ${render(known.field)} by value, which is an identifier`);
    }
  }

  /** Throws unless a field's type is a date or a timestamp. */
  private requireDate(field: FieldReference, use: string): void {
    const type = this.catalog.fields.get(toKey(field))?.type ?? 'unknown';
    if (!isDateType(type)) this.refuse('invalid-field-type', `${use} needs a date, and ${render(field)} is ${type}`);
  }

  /**
   * Chooses the column that counts each key: the one that `keys` names, or else the single key column of the first
   * reached table that has one. A table with two columns for a key leaves the choice to `keys`.
   */
  private resolveCountColumns(): Partial<Record<KeyKind, FieldReference>> {
    const columns: Partial<Record<KeyKind, FieldReference>> = {};
    for (const key of ['user', 'account'] as const) {
      const named = this.aggregate.keys[key];
      if (named !== undefined) {
        const isKeyColumn = this.reached.some((table) =>
          this.listKeyColumns(table, key).some((column) => sameField(column, named)),
        );
        if (!isKeyColumn) {
          this.refuse('missing-key', `keys.${key} names ${render(named)}, which is not a reached ${key} key column`);
        }
        this.lookUp(named, `keys.${key}`);
        this.addLoad(named, 'text');
        columns[key] = named;
        continue;
      }
      for (const table of this.reached) {
        const candidates = this.listKeyColumns(table, key);
        if (candidates.length > 1) {
          this.refuse('ambiguous-key', `${table} has ${candidates.length} ${key} key columns; name one in keys.${key}`);
        }
        const [column] = candidates;
        if (column === undefined) continue;
        this.lookUp(column, `the ${key} count`);
        this.addLoad(column, 'text');
        columns[key] = column;
        break;
      }
    }
    return columns;
  }

  /** Checks a filter and returns it with the mode of its column. */
  private resolveFilter(filter: Filter): ResolvedFilter {
    const use = `the ${filter.op} filter`;
    if (isPresenceFilter(filter)) {
      const known = this.lookUp(filter.field, use);
      const isLength = known.field.class === 'presence-only' || filter.op === 'length-lt' || filter.op === 'length-gte';
      const mode = isLength ? 'length' : 'text';
      this.addLoad(filter.field, mode);
      return { ...filter, mode };
    }
    const known = this.lookUp(filter.field, use);
    if (known.field.class === 'presence-only') {
      this.refuse('presence-only-field', `${use} reads ${render(filter.field)} by value, which is presence-only`);
    }
    this.refuseIdentifier(known, use);
    const values = Array.isArray(filter.value) ? filter.value : [filter.value];
    const isNumeric = isNumericType(known.type);
    if (values.some((value) => typeof value === 'number') && !isNumeric) {
      this.refuse('invalid-field-type', `${use} compares ${render(filter.field)}, a ${known.type}, with a number`);
    }
    const mode = isNumeric ? 'real' : isDateType(known.type) ? 'date' : 'text';
    this.addLoad(filter.field, mode);
    return { ...filter, mode };
  }

  /** Checks a group-by and returns it with the mode of its column. */
  private resolveGroup(group: Aggregate['groupBy'][number]): ResolvedGroup {
    const use = `the ${group.by} group-by`;
    if (group.by === 'presence') {
      const known = this.lookUp(group.field, use);
      const mode = known.field.class === 'presence-only' ? 'length' : 'text';
      this.addLoad(group.field, mode);
      return { ...group, mode };
    }
    if (group.by === 'month') {
      this.read(group.field, use, 'date');
      this.requireDate(group.field, use);
      return { ...group, mode: 'date' };
    }
    const known = this.read(group.field, use, 'text');
    this.refuseIdentifier(known, use);
    return { ...group, mode: 'text' };
  }

  /** Checks a join: both columns are confirmed columns for its key, and its first table is already reached. */
  private resolveJoin(join: Aggregate['joins'][number]): void {
    const use = `the ${join.key} join`;
    if (this.catalog.keys[join.key] === null) this.refuse('missing-key', `${use} needs a confirmed ${join.key} key`);
    if (!this.catalog.tables.has(join.to.table)) {
      this.refuse('unknown-field', `${use} names the table ${join.to.table}, which is not in the classification`);
    }
    for (const side of [join.from, join.to]) {
      if (this.listKeyColumns(side.table, join.key).every((column) => !sameField(column, side))) {
        this.refuse('unjoinable', `${use} names ${render(side)}, which is not a confirmed ${join.key} key column`);
      }
    }
    this.lookUp(join.from, use);
    if (this.reached.includes(join.to.table)) {
      this.refuse('unjoinable', `${use} joins ${join.to.table}, which the aggregate already reaches`);
    }
    this.reached.push(join.to.table);
    this.lookUp(join.to, use);
    this.addLoad(join.from, 'text');
    this.addLoad(join.to, 'text');
  }

  /** Checks a sum: a numeric, non-identifier field of the base table, other than a money column. */
  private resolveMeasure(measure: Measure): void {
    if (measure.counts !== 'amount') return;
    const use = `the measure ${measure.name}`;
    const known = this.read(measure.field, use, 'decimal');
    this.refuseIdentifier(known, use);
    if (measure.field.table !== this.aggregate.table) {
      this.refuse('invalid-field-type', `${use} sums ${render(measure.field)}, which is not on the base table`);
    }
    if (getBaseType(known.type) === 'money' || !isNumericType(known.type)) {
      this.refuse('invalid-field-type', `${use} sums ${render(measure.field)}, a ${known.type}, not a number`);
    }
  }
}

/** Indexes the classified fields with their profiled types. */
function buildCatalog(classification: Classification, profile: Profile): Catalog {
  const types = new Map<string, string>();
  for (const table of profile.tables) {
    for (const column of table.columns) types.set(toKey({ table: table.table, column: column.column }), column.type);
  }
  const fields = new Map<string, CatalogField>();
  for (const field of classification.fields) {
    const type = types.get(toKey(field));
    if (type !== undefined) fields.set(toKey(field), { field, type });
  }
  return { fields, tables: new Set(classification.fields.map((field) => field.table)), keys: classification.keys };
}

/**
 * Returns the table that maps users to accounts: the user key's own table when it holds exactly one account key column,
 * and otherwise the single table that holds exactly one column of each key.
 */
function findBridge(keys: Classification['keys']): { user: FieldReference; account: FieldReference } | undefined {
  if (keys.user !== null) {
    const accounts = listKeyColumns(keys, keys.user.table, 'account');
    const [account] = accounts;
    if (account !== undefined && accounts.length === 1) return { user: keys.user, account };
  }
  const tables = new Set(keys.references.map((reference) => reference.table));
  if (keys.account !== null) tables.add(keys.account.table);
  const bridges = [...tables]
    .map((table) => ({ users: listKeyColumns(keys, table, 'user'), accounts: listKeyColumns(keys, table, 'account') }))
    .filter((columns) => columns.users.length === 1 && columns.accounts.length === 1);
  const [bridge] = bridges;
  const user = bridge?.users[0];
  const account = bridge?.accounts[0];
  return bridges.length === 1 && user !== undefined && account !== undefined ? { user, account } : undefined;
}

/** Returns whether a filter reads only whether its field has a value, or its length. */
function isPresenceFilter(
  filter: Filter,
): filter is Extract<Filter, { op: 'present' | 'absent' | 'length-lt' | 'length-gte' }> {
  return filter.op === 'present' || filter.op === 'absent' || filter.op === 'length-lt' || filter.op === 'length-gte';
}

/** Renders a field as `table.column`. */
function render(field: FieldReference): string {
  return `${field.table}.${field.column}`;
}

/** Returns whether two references name one column. */
function sameField(a: FieldReference, b: FieldReference): boolean {
  return a.table === b.table && a.column === b.column;
}

/** Returns the catalog key of a field. */
function toKey(field: FieldReference): string {
  return `${field.table}\t${field.column}`;
}

// endregion | Helpers

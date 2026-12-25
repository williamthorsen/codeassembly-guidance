/**
 * Computes the aggregates of a dump source's plan from its dump, under its confirmed classification, and writes them
 * as the source's answers. The dump's rows are held only in an in-memory database, in the columns that the plan reads.
 */
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { CommandError } from '../assess-security/command-error.ts';
import {
  type LoadMode,
  resolveAggregates,
  type ResolvedExclusion,
  type ResolvedFilter,
  type ResolvedQuery,
} from './aggregate-spec.ts';
import {
  assignSlugs,
  describeDefinitions,
  describeFilters,
  type ExclusionFacts,
  type GroupRow,
  OPERATORS,
} from './answer-text.ts';
import { requireConfirmedClassification } from './classification.ts';
import { ColumnStore } from './column-store.ts';
import { readDump } from './dump-reader.ts';
import { AggregatePlanSchema, type FieldReference, type Profile, ProfileSchema } from './dump-schemas.ts';
import {
  getFileSourceDir,
  readInputs,
  readJsonFile,
  requireDumpFormat,
  requireFileSource,
  resolveSourcePath,
  writeJsonFile,
} from './run-files.ts';
import { type Answers, CoverageSchema } from './schemas.ts';
import { bindMarkers, summarizeMatches, TestAccountCollector } from './test-accounts.ts';

/**
 * The most distinct combinations of value group-by values, before suppression, that one aggregate may produce. A
 * month or presence group-by does not count toward it: The months of the data bound the one, and two values the other.
 */
export const MAX_GROUPS = 100;

/** The fewest distinct users, and distinct accounts, that a group must contain to be reported. */
export const MIN_CELL_SIZE = 5;

/**
 * What `aggregate` reports: the answers file and counts that contain no value of the dump, with the distinct test
 * accounts excluded and the markers that did not match any account.
 */
export interface AggregateResult {
  path: string;
  aggregates: number;
  figures: number;
  suppressedGroups: number;
  declined: number;
  excludedAccounts: number;
  unmatchedMarkers: string[];
}

/**
 * Computes every aggregate of `file/{source}/plan.json` from the source's dump and writes `file/{source}/answers.json`
 * once all of them have computed. The plan is checked against `coverage.json` and the feature areas of `inputs.md`
 * before the dump is read. The source's test-account markers are resolved in the same pass of the dump, and every
 * aggregate excludes the accounts that they match. A relative dump path resolves against `root`.
 */
export async function writeAggregates(input: {
  runDir: string;
  source: string;
  root: string;
}): Promise<AggregateResult> {
  const listed = requireFileSource(input.runDir, input.source);
  const format = requireDumpFormat(listed, 'aggregate');
  const classification = requireConfirmedClassification(input.runDir, input.source);
  const dir = getFileSourceDir(input.runDir, input.source);
  const profile = readJsonFile(path.join(dir, 'profile.json'), ProfileSchema, 'missing-profile');
  const plan = readJsonFile(path.join(dir, 'plan.json'), AggregatePlanSchema, 'missing-plan');
  const coverage = readJsonFile(path.join(input.runDir, 'coverage.json'), CoverageSchema, 'missing-coverage');
  const inputs = readInputs(input.runDir);
  const markers = inputs.testAccounts.filter((marker) => marker.source === input.source);
  const queries = resolveAggregates({
    plan,
    source: input.source,
    classification,
    profile,
    coverage: coverage.entries,
    featureAreas: inputs.featureAreas,
    excludeTestAccounts: markers.length > 0,
  });
  const collector = new TestAccountCollector(bindMarkers({ markers, classification, profile }));

  const database = new DatabaseSync(':memory:');
  try {
    const store = new ColumnStore(
      database,
      queries.flatMap((query) => query.loads),
    );
    await store.load(collector.tap(readDump(resolveSourcePath(listed.access, input.root), format)));
    database.exec('CREATE TABLE excluded_accounts (id TEXT PRIMARY KEY)');
    const insert = database.prepare('INSERT INTO excluded_accounts (id) VALUES (?)');
    for (const id of collector.listExcluded()) insert.run(id);
    const summary = summarizeMatches(collector);
    const exclusion: ExclusionFacts | undefined =
      markers.length === 0 ? undefined : { excluded: summary.excluded, markers: summary.markers };
    const computed = queries.map((query) => computeAnswer(database, store, query, { profile, exclusion }));
    const answers: Answers = { answers: computed.map((entry) => entry.answer) };
    const answersPath = path.join(dir, 'answers.json');
    writeJsonFile(answersPath, answers);
    return {
      path: answersPath,
      aggregates: computed.length,
      figures: computed.reduce((total, entry) => total + entry.answer.figures.length, 0),
      suppressedGroups: computed.reduce((total, entry) => total + entry.suppressed, 0),
      declined: computed.filter((entry) => entry.answer.status === 'declined').length,
      excludedAccounts: summary.excluded,
      unmatchedMarkers: summary.unmatched,
    };
  } finally {
    database.close();
  }
}

// region | Helpers

type Answer = Answers['answers'][number];

/** Returns the day after an ISO date, as an ISO date. */
function addDay(date: string): string {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/**
 * Returns the condition that drops a row of an excluded account, or of a user who belongs to one. A row whose column is
 * null is kept.
 */
function buildExclusion(
  exclusion: ResolvedExclusion,
  store: ColumnStore,
  column: (field: FieldReference, mode: LoadMode) => string,
): string {
  const target = column(exclusion.column, 'text');
  if (exclusion.via === 'account') {
    return `(${target} IS NULL OR ${target} NOT IN (SELECT id FROM excluded_accounts))`;
  }
  const { bridge } = exclusion;
  const user = store.column('xb', bridge.user, 'text');
  // A null in the list would make `NOT IN` null, and so drop the row, for every user that the list does not contain.
  const users = `SELECT ${user} FROM ${store.table(bridge.user.table)} AS xb WHERE ${user} IS NOT NULL AND ${store.column('xb', bridge.account, 'text')} IN (SELECT id FROM excluded_accounts)`;
  return `(${target} IS NULL OR ${target} NOT IN (${users}))`;
}

/** Returns the SQL condition and the parameters of one filter. */
function buildCondition(column: string, filter: ResolvedFilter): { sql: string; params: SQLInputValue[] } {
  switch (filter.op) {
    case 'present':
      return { sql: `${column} IS NOT NULL`, params: [] };
    case 'absent':
      return { sql: `${column} IS NULL`, params: [] };
    case 'in':
      return { sql: `${column} IN (${filter.value.map(() => '?').join(', ')})`, params: filter.value };
    default:
      return { sql: `${column} ${OPERATORS[filter.op]} ?`, params: [filter.value] };
  }
}

/** Compares two raw group values: null first, then numbers, then strings by code unit. */
function compareValues(a: string | number | null, b: string | number | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : 1;
}

/** Computes one aggregate's answer and the number of groups that it suppressed. */
function computeAnswer(
  database: DatabaseSync,
  store: ColumnStore,
  query: ResolvedQuery,
  context: { profile: Profile; exclusion: ExclusionFacts | undefined },
): { answer: Answer; suppressed: number } {
  const { profile } = context;
  const { aggregate } = query;
  const aliases = new Map(
    [aggregate.table, ...aggregate.joins.map((join) => join.to.table)].map((table, index) => [table, `q${index}`]),
  );
  /** Returns the alias of a reached table in the query. */
  function alias(table: string): string {
    return aliases.get(table) ?? 'q0';
  }
  /** Returns the SQL name of a loaded column, qualified by its table's alias. */
  function column(field: FieldReference, mode: LoadMode): string {
    return store.column(alias(field.table), field, mode);
  }

  const from = [
    `${store.table(aggregate.table)} AS q0`,
    ...aggregate.joins.map(
      (join) =>
        `JOIN ${store.table(join.to.table)} AS ${alias(join.to.table)} ON ${column(join.from, 'text')} = ${column(join.to, 'text')}`,
    ),
  ].join(' ');
  const conditions: string[] = [];
  const params: SQLInputValue[] = [];
  const windowColumn = column(aggregate.window.field, 'date');
  if (aggregate.window.from !== null) {
    conditions.push(`${windowColumn} >= ?`);
    params.push(aggregate.window.from);
  }
  conditions.push(`${windowColumn} < ?`);
  params.push(addDay(aggregate.window.to));
  for (const filter of query.filters) {
    const condition = buildCondition(column(filter.field, filter.mode), filter);
    conditions.push(condition.sql);
    params.push(...condition.params);
  }
  if (query.exclusion !== undefined) conditions.push(buildExclusion(query.exclusion, store, column));
  const where = `WHERE ${conditions.join(' AND ')}`;
  const groupExpressions = query.groups.map((group) => {
    const groupColumn = column(group.field, group.mode);
    if (group.by === 'presence') return `CASE WHEN ${groupColumn} IS NULL THEN 0 ELSE 1 END`;
    if (group.by === 'month') return `substr(${groupColumn}, 1, 7)`;
    return groupColumn;
  });
  const keys = (['user', 'account'] as const).filter((key) => query.countColumns[key] !== undefined);
  const select = [
    ...groupExpressions.map((expression, index) => `${expression} AS g${index}`),
    ...keys.map((key) => {
      const countColumn = query.countColumns[key];
      return `COUNT(DISTINCT ${countColumn === undefined ? 'NULL' : column(countColumn, 'text')}) AS k_${key}`;
    }),
  ];
  const groupBy =
    groupExpressions.length === 0 ? '' : ` GROUP BY ${groupExpressions.map((_e, index) => `g${index}`).join(', ')}`;
  const rows = database.prepare(`SELECT ${select.join(', ')} FROM ${from} ${where}${groupBy}`).all(...params);
  const valuePositions = query.groups
    .entries()
    .filter(([, group]) => group.by === 'value')
    .map(([index]) => index)
    .toArray();
  const valueCombinations = new Set(
    rows.map((row) => toGroupKey(valuePositions.map((index) => readGroupValue(row[`g${index}`])))),
  );
  if (valuePositions.length > 0 && valueCombinations.size > MAX_GROUPS) {
    throw new CommandError(
      'too-many-groups',
      `${aggregate.id}: the value group-by yields ${valueCombinations.size} groups, above ${MAX_GROUPS}`,
    );
  }
  const groups: GroupRow[] = rows
    .map((row) => ({
      values: groupExpressions.map((_e, index) => readGroupValue(row[`g${index}`])),
      counts: Object.fromEntries(keys.map((key) => [key, Number(row[`k_${key}`] ?? 0)])),
    }))
    .toSorted((a, b) => {
      for (const [index, value] of a.values.entries()) {
        const order = compareValues(value, b.values[index] ?? null);
        if (order !== 0) return order;
      }
      return 0;
    });
  const kept = groups.filter((group) => keys.every((key) => (group.counts[key] ?? 0) >= MIN_CELL_SIZE));
  const suppressed = groups.length - kept.length;
  const slugs = assignSlugs(kept, query);
  const sums = computeSums(database, query, { from, where, params, groupExpressions, column });

  const figures: Answer['figures'] = kept.flatMap((group, index) => {
    const suffix = groupExpressions.length === 0 ? '' : `-${slugs[index] ?? ''}`;
    return aggregate.measures.map((measure): Answer['figures'][number] => {
      const name = `${measure.name}${suffix}`;
      if (measure.counts === 'amount') {
        const value = sums.get(measure.name)?.get(toGroupKey(group.values)) ?? 0;
        return { name, value, counts: 'amount', currency: measure.currency };
      }
      const key = measure.counts === 'users' ? 'user' : 'account';
      return { name, value: group.counts[key] ?? 0, counts: measure.counts };
    });
  });
  return {
    answer: {
      id: aggregate.id,
      status: kept.length === 0 ? 'declined' : 'answered',
      window: {
        from: aggregate.window.from ?? findEarliestDate(profile, aggregate.window.field, aggregate.window.to),
        to: aggregate.window.to,
      },
      definitions: describeDefinitions(query, {
        keys,
        minCellSize: MIN_CELL_SIZE,
        suppressed,
        kept,
        slugs,
        exclusion: context.exclusion,
      }),
      filters: describeFilters(query),
      figures,
      tables: [],
    },
    suppressed,
  };
}

/**
 * Sums each amount measure per group, over the distinct base rows of the group, in exact decimal arithmetic, and
 * returns the sums by measure and group key.
 */
function computeSums(
  database: DatabaseSync,
  query: ResolvedQuery,
  parts: {
    from: string;
    where: string;
    params: SQLInputValue[];
    groupExpressions: string[];
    column: (field: FieldReference, mode: LoadMode) => string;
  },
): Map<string, Map<string, number>> {
  const sums = new Map<string, Map<string, number>>();
  for (const measure of query.aggregate.measures) {
    if (measure.counts !== 'amount') continue;
    const select = [
      ...parts.groupExpressions.map((expression, index) => `${expression} AS g${index}`),
      'q0.rowid AS r',
      `${parts.column(measure.field, 'decimal')} AS v`,
    ];
    const rows = database
      .prepare(`SELECT DISTINCT ${select.join(', ')} FROM ${parts.from} ${parts.where}`)
      .all(...parts.params);
    const byGroup = new Map<string, string[]>();
    for (const row of rows) {
      const amount = row['v'];
      if (typeof amount !== 'string') continue;
      const key = toGroupKey(parts.groupExpressions.map((_e, index) => readGroupValue(row[`g${index}`])));
      byGroup.set(key, [...(byGroup.get(key) ?? []), amount]);
    }
    sums.set(measure.name, new Map([...byGroup].map(([key, amounts]) => [key, sumDecimals(amounts)])));
  }
  return sums;
}

/** Returns the earliest date of a field that the profile records, or the window's end when it records none. */
function findEarliestDate(profile: Profile, field: FieldReference, fallback: string): string {
  const range = profile.tables
    .find((table) => table.table === field.table)
    ?.columns.find((column) => column.column === field.column)?.dateRange;
  return range === null || range === undefined ? fallback : range.min.slice(0, 10);
}

/** Returns a group value read from a result row as a string, a number, or null. */
function readGroupValue(value: unknown): string | number | null {
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  return null;
}

/**
 * Sums decimal strings exactly: each is scaled to the largest number of fraction digits among them, summed as a
 * `BigInt`, and rendered back as a decimal string for `Number`.
 */
function sumDecimals(amounts: readonly string[]): number {
  const scale = Math.max(0, ...amounts.map((amount) => amount.split('.', 2)[1]?.length ?? 0));
  let total = 0n;
  for (const amount of amounts) {
    const negative = amount.startsWith('-');
    const [whole = '0', fraction = ''] = amount.replace(/^-/, '').split('.', 2);
    const scaled = BigInt(`${whole}${fraction.padEnd(scale, '0')}`);
    total += negative ? -scaled : scaled;
  }
  const sign = total < 0n ? '-' : '';
  const digits = String(total < 0n ? -total : total).padStart(scale + 1, '0');
  const rendered = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return Number(`${sign}${rendered}`);
}

/** Returns the key of a group's raw values. */
function toGroupKey(values: ReadonlyArray<string | number | null>): string {
  return JSON.stringify(values);
}

// endregion | Helpers

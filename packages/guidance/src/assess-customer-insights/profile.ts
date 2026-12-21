/** Profiles a database-dump source and proposes its field classification, writing neither a row nor a field's value. */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { findClasses, PERSONAL_DATA_CLASSES, type PersonalDataClass } from '../assess-security/personal-data.ts';
import {
  classifyColumns,
  type ColumnFacts,
  type ForeignKey,
  isDateType,
  isTextType,
  type ProtectedField,
} from './classify.ts';
import { readDump } from './dump-reader.ts';
import {
  type Classification,
  ClassificationSchema,
  type FieldClass,
  type LengthBucket,
  type Profile,
} from './dump-schemas.ts';
import { getSourceFormat, readInputs, readJsonFile, requireFileSource, writeJsonFile } from './run-files.ts';

/** The most non-null values per column that the personal-data scan reads, which bounds its cost on a large table. */
export const SCAN_LIMIT = 10_000;

/** What `profile` reports: its files, whether it kept a confirmed classification, and counts that contain no value. */
export interface ProfileResult {
  profilePath: string;
  classificationPath: string;
  classificationKept: boolean;
  tables: number;
  fields: Record<FieldClass, number>;
  protectedFieldsIgnored: string[];
}

/** Returns the directory of a file source's profile and classification. */
export function getFileSourceDir(runDir: string, source: string): string {
  return path.join(runDir, 'file', source);
}

/**
 * Streams a file source's dump, then writes its profile and, unless a confirmed classification exists, its proposed
 * classification. A relative dump path resolves against `root`.
 */
export async function writeProfile(input: {
  runDir: string;
  source: string;
  root: string;
  now: Date;
}): Promise<ProfileResult> {
  const listed = requireFileSource(input.runDir, input.source);
  const format = getSourceFormat(listed);
  if (format === 'other') {
    throw new CommandError('unsupported-format', `"${input.source}" has the format other, which profile cannot read`);
  }
  const { fields: protectedFields, ignored } = parseProtectedFields(
    readInputs(input.runDir).context['protected-fields'].value,
  );
  const tables = new Map<string, TableStats>();
  const primaryKeys = new Map<string, string[]>();
  const foreignKeys: ForeignKey[] = [];
  const events = readDump(resolveDumpPath(listed.access, input.root), format);
  for await (const event of events) {
    switch (event.kind) {
      case 'table':
        tables.set(event.table, buildTableStats(event.table, true, event.columns));
        break;
      case 'primary-key':
        primaryKeys.set(event.table, event.columns);
        break;
      case 'foreign-key':
        foreignKeys.push(event);
        break;
      case 'copy':
        prepareCopy(tables, event.table, event.columns);
        break;
      case 'row': {
        const table = tables.get(event.table);
        if (table !== undefined) countRow(table, event.values);
        break;
      }
    }
  }
  const columns = tables
    .values()
    .flatMap((table) => table.columns.map((column) => toFacts(table, column)))
    .toArray();
  const proposal = classifyColumns({ columns, primaryKeys, foreignKeys, protectedFields });

  const dir = getFileSourceDir(input.runDir, input.source);
  const profilePath = path.join(dir, 'profile.json');
  const classificationPath = path.join(dir, 'classification.json');
  const existing = existsSync(classificationPath)
    ? readJsonFile(classificationPath, ClassificationSchema, 'missing-classification')
    : undefined;
  const classificationKept = existing?.confirmed !== null && existing !== undefined;
  // A confirmed classification governs the profile's redaction; the proposal covers any column that it does not list.
  const classes = new Map(proposal.fields.map((field) => [`${field.table}\t${field.column}`, field.class]));
  const confirmedFields = classificationKept ? existing.fields : [];
  for (const field of confirmedFields) {
    classes.set(`${field.table}\t${field.column}`, field.class);
  }
  writeJsonFile(profilePath, buildProfile(input.source, input.now, tables, classes));
  if (!classificationKept) {
    const classification: Classification = {
      source: input.source,
      proposedAt: input.now.toISOString(),
      confirmed: null,
      ...proposal,
    };
    writeJsonFile(classificationPath, classification);
  }
  return {
    profilePath,
    classificationPath,
    classificationKept,
    tables: tables.size,
    fields: countClasses(classes.values()),
    protectedFieldsIgnored: ignored,
  };
}

/**
 * Returns a date or timestamp as an ISO 8601 string that sorts as it compares: a date as `YYYY-MM-DD`, a timestamp
 * without a zone as local time, and one with a zone in UTC. A value of another shape, such as `infinity`, is skipped.
 */
export function normalizeDate(value: string): string | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2}(?::?\d{2})?)?)?$/.exec(value);
  if (match === null) return undefined;
  const [, day, time, zone] = match;
  if (time === undefined) return day;
  if (zone === undefined) return `${day}T${time}`;
  const offset = zone.length === 3 ? `${zone}:00` : zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2');
  const parsed = new Date(`${day}T${time}${offset}`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

/**
 * Reads the `protected-fields` value as comma-separated fields, `column`, `table.column`, or `schema.table.column`, and
 * returns the tokens of any other shape, such as prose, as ignored.
 */
export function parseProtectedFields(value: string | null): { fields: ProtectedField[]; ignored: string[] } {
  const fields: ProtectedField[] = [];
  const ignored: string[] = [];
  const parts = (value ?? '').split(',');
  for (const part of parts) {
    const token = part.trim();
    if (token === '') continue;
    if (!/^[A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*){0,2}$/.test(token)) {
      ignored.push(token);
      continue;
    }
    const names = token.toLowerCase().split('.');
    const column = names.pop() ?? '';
    fields.push({ table: names.length === 0 ? undefined : names.join('.'), column });
  }
  return { fields, ignored };
}

/** Resolves a file source's `access` as a path: `~/` against the home directory, a relative path against `root`. */
export function resolveDumpPath(access: string, root: string): string {
  if (access.startsWith('~/')) return path.join(homedir(), access.slice(2));
  return path.resolve(root, access);
}

// region | Helpers

interface ColumnStats {
  name: string;
  type: string;
  nonNull: number;
  dateMin: string | undefined;
  dateMax: string | undefined;
  lengths: Record<LengthBucket, number> | undefined;
  scanned: number;
  matches: Partial<Record<PersonalDataClass, number>>;
}

interface TableStats {
  table: string;
  defined: boolean;
  rows: number;
  columns: ColumnStats[];
  /** The index in `columns` of each field of the current `COPY` block. */
  copyOrder: number[];
}

/** Builds the profile, leaving out the date range of a protected column. */
function buildProfile(
  source: string,
  now: Date,
  tables: ReadonlyMap<string, TableStats>,
  classes: ReadonlyMap<string, FieldClass>,
): Profile {
  return {
    source,
    profiledAt: now.toISOString(),
    tables: tables
      .values()
      .map((table) => ({
        table: table.table,
        defined: table.defined,
        rows: table.rows,
        columns: table.columns.map((column) => {
          const isProtected = classes.get(`${table.table}\t${column.name}`) === 'protected';
          const hasRange = !isProtected && column.dateMin !== undefined && column.dateMax !== undefined;
          return {
            column: column.name,
            type: column.type,
            nullRate: table.rows === 0 ? 0 : Math.round((1 - column.nonNull / table.rows) * 10_000) / 10_000,
            dateRange: hasRange ? { min: column.dateMin ?? '', max: column.dateMax ?? '' } : null,
            lengths: column.lengths ?? null,
          };
        }),
      }))
      .toArray(),
  };
}

/** Builds the empty counters of one column. */
function buildColumnStats(name: string, type: string): ColumnStats {
  const lengths = isTextType(type)
    ? { '0': 0, '1-10': 0, '11-50': 0, '51-100': 0, '101-500': 0, '500+': 0 }
    : undefined;
  return { name, type, nonNull: 0, dateMin: undefined, dateMax: undefined, lengths, scanned: 0, matches: {} };
}

/** Builds the counters of a table whose columns are known. */
function buildTableStats(
  table: string,
  defined: boolean,
  columns: ReadonlyArray<{ name: string; type: string }>,
): TableStats {
  return {
    table,
    defined,
    rows: 0,
    columns: columns.map((column) => buildColumnStats(column.name, column.type)),
    copyOrder: columns.map((_column, index) => index),
  };
}

/** Counts each class among the fields. */
function countClasses(classes: Iterable<FieldClass>): Record<FieldClass, number> {
  const counts: Record<FieldClass, number> = { readable: 0, 'presence-only': 0, protected: 0 };
  for (const fieldClass of classes) counts[fieldClass] += 1;
  return counts;
}

/** Adds one row's values to its table's counters. */
function countRow(table: TableStats, values: ReadonlyArray<string | null>): void {
  table.rows += 1;
  for (const [index, value] of values.entries()) {
    const column = table.columns[table.copyOrder[index] ?? -1];
    if (column === undefined || value === null) continue;
    column.nonNull += 1;
    if (column.lengths !== undefined) countText(column, column.lengths, value);
    if (isDateType(column.type)) countDate(column, value);
  }
}

/** Widens a date column's range to include a value. */
function countDate(column: ColumnStats, value: string): void {
  const date = normalizeDate(value);
  if (date === undefined) return;
  if (column.dateMin === undefined || date < column.dateMin) column.dateMin = date;
  if (column.dateMax === undefined || date > column.dateMax) column.dateMax = date;
}

/** Counts a text value's length bucket and, within the scan limit, the personal-data classes that it matches. */
function countText(column: ColumnStats, lengths: Record<LengthBucket, number>, value: string): void {
  lengths[getLengthBucket(value.length)] += 1;
  if (column.scanned >= SCAN_LIMIT) return;
  column.scanned += 1;
  for (const dataClass of findClasses(value, PERSONAL_DATA_CLASSES)) {
    column.matches[dataClass] = (column.matches[dataClass] ?? 0) + 1;
  }
}

/** Returns the bucket of a length. */
function getLengthBucket(length: number): LengthBucket {
  if (length === 0) return '0';
  if (length <= 10) return '1-10';
  if (length <= 50) return '11-50';
  if (length <= 100) return '51-100';
  if (length <= 500) return '101-500';
  return '500+';
}

/** Maps the fields of a `COPY` block to its table's columns, creating a table that the dump did not define. */
function prepareCopy(tables: Map<string, TableStats>, table: string, columns: readonly string[] | null): void {
  const known = tables.get(table);
  if (known === undefined) {
    tables.set(
      table,
      buildTableStats(
        table,
        false,
        (columns ?? []).map((name) => ({ name, type: 'unknown' })),
      ),
    );
    return;
  }
  if (columns === null) return;
  known.copyOrder = columns.map((name) => {
    const index = known.columns.findIndex((column) => column.name === name);
    if (index !== -1) return index;
    known.columns.push(buildColumnStats(name, 'unknown'));
    return known.columns.length - 1;
  });
}

/** Returns what the classifier reads from a column's counters. */
function toFacts(table: TableStats, column: ColumnStats): ColumnFacts {
  const lengths = column.lengths;
  return {
    table: table.table,
    column: column.name,
    type: column.type,
    nonNull: column.nonNull,
    scanned: column.scanned,
    matches: column.matches,
    overLong: lengths === undefined ? 0 : lengths['101-500'] + lengths['500+'],
  };
}

// endregion | Helpers

/**
 * Holds the columns that an aggregate plan reads in an in-memory SQLite database, loaded from a dump's rows, under
 * generated table and column names.
 */
import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite';

import { CommandError } from '../assess-security/command-error.ts';
import type { LoadColumn, LoadMode } from './aggregate-spec.ts';
import type { DumpEvent } from './dump-reader.ts';
import type { FieldReference } from './dump-schemas.ts';
import { normalizeDate } from './profile.ts';

/**
 * The in-memory tables of the loaded columns. Each dump table becomes `t{n}`, and each loaded column and mode becomes
 * `c{n}`, so that no name from the dump reaches the SQL.
 */
export class ColumnStore {
  private readonly columns = new Map<string, Map<string, string>>();
  private readonly tables = new Map<string, string>();
  private readonly definitions = new Map<string, string[]>();

  constructor(
    private readonly database: DatabaseSync,
    loads: readonly LoadColumn[],
  ) {
    for (const load of loads) {
      if (!this.tables.has(load.table)) this.tables.set(load.table, `t${this.tables.size}`);
      const byKey = this.columns.get(load.table) ?? new Map<string, string>();
      const key = `${load.column}\t${load.mode}`;
      if (!byKey.has(key)) byKey.set(key, `c${byKey.size}`);
      this.columns.set(load.table, byKey);
    }
    for (const [table, name] of this.tables) {
      const columns = [...(this.columns.get(table) ?? new Map<string, string>())].map(
        ([key, column]) => `${column} ${SQL_TYPES[parseColumnKey(key).mode]}`,
      );
      database.exec(`CREATE TABLE ${name} (${columns.join(', ')})`);
    }
  }

  /** Returns the SQL name of a loaded column in one mode, qualified by its table's alias. */
  column(alias: string, field: FieldReference, mode: LoadMode): string {
    const name = this.columns.get(field.table)?.get(`${field.column}\t${mode}`);
    if (name === undefined) throw new Error(`${field.table}.${field.column} was not loaded as ${mode}`);
    return `${alias}.${name}`;
  }

  /** Streams the dump's rows of the loaded tables into the database, in one transaction. */
  async load(events: AsyncIterable<DumpEvent>): Promise<void> {
    let current: LoadingTable | undefined;
    this.database.exec('BEGIN');
    try {
      for await (const event of events) {
        if (event.kind === 'table') {
          this.definitions.set(
            event.table,
            event.columns.map((column) => column.name),
          );
        } else if (event.kind === 'copy') {
          current = this.prepareCopy(event.table, event.columns);
        } else if (event.kind === 'row' && current !== undefined) {
          const row = current.slots.map((slot) => convertValue(event.values[slot.index] ?? null, slot, event.table));
          current.insert.run(...row);
        }
      }
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  /** Returns the SQL name of a dump table. */
  table(table: string): string {
    const name = this.tables.get(table);
    if (name === undefined) throw new Error(`${table} was not loaded`);
    return name;
  }

  /** Maps a `COPY` block's fields to the loaded columns of its table, or returns nothing for a table not loaded. */
  private prepareCopy(table: string, copyColumns: readonly string[] | null): LoadingTable | undefined {
    const name = this.tables.get(table);
    const byKey = this.columns.get(table);
    if (name === undefined || byKey === undefined) return undefined;
    const order = copyColumns ?? this.definitions.get(table) ?? [];
    const targets: string[] = [];
    const slots: RowSlot[] = [];
    for (const [key, column] of byKey) {
      const { column: source, mode } = parseColumnKey(key);
      const index = order.indexOf(source);
      if (index === -1) continue;
      targets.push(column);
      slots.push({ index, column: source, mode });
    }
    const placeholders = targets.map(() => '?').join(', ');
    const sql =
      targets.length === 0
        ? `INSERT INTO ${name} DEFAULT VALUES`
        : `INSERT INTO ${name} (${targets.join(', ')}) VALUES (${placeholders})`;
    return { insert: this.database.prepare(sql), slots };
  }
}

// region | Helpers

/** How one field of a `COPY` row is stored: the position of its value, and the column and the mode that take it. */
interface RowSlot {
  index: number;
  column: string;
  mode: LoadMode;
}

/** A table being loaded: its insert statement and the slots of the current `COPY` block. */
interface LoadingTable {
  insert: StatementSync;
  slots: RowSlot[];
}

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

const SQL_TYPES: Readonly<Record<LoadMode, string>> = {
  date: 'TEXT',
  decimal: 'TEXT',
  length: 'INTEGER',
  real: 'REAL',
  text: 'TEXT',
};

/** Converts one `COPY` value into the stored form of a mode, refusing an amount that is not a decimal. */
function convertValue(value: string | null, slot: RowSlot, table: string): SQLInputValue {
  if (value === null) return null;
  switch (slot.mode) {
    case 'date':
      return normalizeDate(value) ?? null;
    case 'length':
      return value.length;
    case 'real': {
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }
    case 'decimal':
      if (!DECIMAL.test(value)) {
        throw new CommandError('invalid-amount', `${table}.${slot.column} holds a value that is not a decimal`);
      }
      return value;
    case 'text':
      return value;
  }
}

/** Returns whether a string names a load mode. */
function isLoadMode(value: string): value is LoadMode {
  return Object.hasOwn(SQL_TYPES, value);
}

/** Splits a column key into its source column and its mode. */
function parseColumnKey(key: string): { column: string; mode: LoadMode } {
  const [column = '', mode = 'text'] = key.split('\t', 2);
  return { column, mode: isLoadMode(mode) ? mode : 'text' };
}

// endregion | Helpers

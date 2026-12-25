/** Builds the SQL conditions of an aggregate's filters and of its exclusion of test accounts. */
import type { SQLInputValue } from 'node:sqlite';

import type { LoadMode, ResolvedExclusion, ResolvedFilter } from './aggregate-spec.ts';
import { OPERATORS } from './answer-text.ts';
import type { ColumnStore } from './column-store.ts';
import type { FieldReference } from './dump-schemas.ts';

/** Returns the SQL condition and the parameters of one filter. */
export function buildCondition(column: string, filter: ResolvedFilter): { sql: string; params: SQLInputValue[] } {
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

/**
 * Returns the condition that drops a row of an excluded account, or of a user who belongs to one. A row whose column is
 * null is kept.
 */
export function buildExclusion(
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

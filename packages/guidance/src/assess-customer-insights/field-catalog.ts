/** Indexes a dump's classified fields with their profiled types, and finds the table that maps users to accounts. */
import { listKeyColumns } from './classification.ts';
import type { Classification, ClassifiedField, FieldReference, Profile } from './dump-schemas.ts';

/** Indexes the classified fields with their profiled types. */
export function buildCatalog(classification: Classification, profile: Profile): Catalog {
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

/** The classified columns of a dump, its tables, and its confirmed keys. */
export interface Catalog {
  fields: ReadonlyMap<string, CatalogField>;
  tables: ReadonlySet<string>;
  keys: Classification['keys'];
}

/** What the resolver knows about one column: its class, whether it is an identifier, and its type. */
export interface CatalogField {
  field: ClassifiedField;
  type: string;
}

/**
 * Returns the table that maps users to accounts: the user key's own table when it holds exactly one account key column,
 * and otherwise the single table that holds exactly one column of each key.
 */
export function findBridge(
  keys: Classification['keys'],
): { user: FieldReference; account: FieldReference } | undefined {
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

/** Returns the catalog key of a field. */
export function toKey(field: FieldReference): string {
  return `${field.table}\t${field.column}`;
}

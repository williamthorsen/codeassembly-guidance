/** Proposes a class for each field of a dump and its user and account join keys, from the profile's counters alone. */
import { PERSONAL_DATA_CLASSES, type PersonalDataClass } from '../assess-security/personal-data.ts';
import type { Classification, ClassifiedField, FieldClass } from './dump-schemas.ts';

/** What the classifier knows about one column: its name and type, and counters that never contain a value. */
export interface ColumnFacts {
  table: string;
  column: string;
  type: string;
  nonNull: number;
  /** The non-null values that the personal-data scan read. */
  scanned: number;
  /** Per class, the scanned values that match it. */
  matches: Partial<Record<PersonalDataClass, number>>;
  /** The non-null values longer than 100 characters. */
  overLong: number;
}

/** A field that `protected-fields` names: a bare column, which applies to every table, or a column of one table. */
export interface ProtectedField {
  table: string | undefined;
  column: string;
}

/** A foreign key of the dump, one column to one column. */
export interface ForeignKey {
  table: string;
  column: string;
  references: { table: string; column: string };
}

/** Classifies every column, and proposes the join keys from the dump's keys and table names. */
export function classifyColumns(input: {
  columns: readonly ColumnFacts[];
  primaryKeys: ReadonlyMap<string, readonly string[]>;
  foreignKeys: readonly ForeignKey[];
  protectedFields: readonly ProtectedField[];
}): Pick<Classification, 'fields' | 'keys'> {
  const fields = input.columns.map((facts): ClassifiedField => {
    const { fieldClass, reason } = classifyColumn(facts, input.protectedFields);
    const identifier =
      (input.primaryKeys.get(facts.table) ?? []).includes(facts.column) ||
      input.foreignKeys.some((key) => key.table === facts.table && key.column === facts.column) ||
      getBaseType(facts.type) === 'uuid' ||
      isIdentifierToken(tokenize(facts.column).at(-1) ?? '');
    return { table: facts.table, column: facts.column, class: fieldClass, identifier, reason };
  });
  const user = findKey(USER_TABLES, input.primaryKeys, input.foreignKeys);
  const account = findKey(ACCOUNT_TABLES, input.primaryKeys, input.foreignKeys);
  const references = [
    ...listReferences(user, 'user', input.foreignKeys),
    ...listReferences(account, 'account', input.foreignKeys),
  ];
  return { fields, keys: { user, account, references } };
}

/**
 * Returns the type without its schema, its precision or length modifiers wherever they appear, or its array brackets:
 * `character varying`, `timestamp without time zone`, `citext`.
 */
export function getBaseType(type: string): string {
  return type
    .replace(/\[\]$/, '')
    .replaceAll(/\s*\(\s*\d+(?:\s*,\s*\d+)?\s*\)/g, '')
    .replace(/^\w+\./, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** Returns whether a column type counts as text for its length distribution and its personal-data scan. */
export function isTextType(type: string): boolean {
  const base = getBaseType(type);
  return type.endsWith('[]') || TEXT_TYPES.has(base) || !KNOWN_TYPES.has(base);
}

/** Returns whether a column type is a date or a timestamp. */
export function isDateType(type: string): boolean {
  return DATE_TYPES.has(getBaseType(type));
}

// region | Helpers

/** The unqualified names of an account table, in the plural and the singular forms that schema generators use. */
const ACCOUNT_TABLES = new Set([
  'account',
  'accounts',
  'companies',
  'company',
  'org',
  'organization',
  'organizations',
  'orgs',
  'team',
  'teams',
  'workspace',
  'workspaces',
]);

const DATE_TYPES = new Set(['date', 'timestamp', 'timestamp with time zone', 'timestamp without time zone']);

const FREE_TEXT_HINTS = ['note', 'comment', 'body', 'description', 'message', 'content', 'text', 'bio', 'memo'];

/** The types that are neither text nor unknown; a type outside this set and the text types is treated as text. */
const KNOWN_TYPES = new Set([
  ...DATE_TYPES,
  'bigint',
  'bigserial',
  'boolean',
  'bytea',
  'double precision',
  'inet',
  'int',
  'integer',
  'interval',
  'json',
  'jsonb',
  'money',
  'numeric',
  'real',
  'serial',
  'smallint',
  'time',
  'time with time zone',
  'time without time zone',
  'uuid',
]);

/** The name tokens of a field that can place a person: coordinates, street lines, and postal codes. */
const LOCATION_HINTS = ['lat', 'lng', 'latitude', 'longitude', 'line1', 'line2', 'postal', 'zip'];

const PERSONAL_HINTS = [
  'email',
  'phone',
  'first_name',
  'last_name',
  'name',
  'username',
  'fullname',
  'nickname',
  'displayname',
  'address',
  'ip',
  'password',
  'token',
  'secret',
  'hash',
  'birth',
  'born',
  'dob',
  'gender',
  'pronoun',
];

const TEXT_TYPES = new Set(['text', 'character varying', 'varchar', 'character', 'char', 'citext']);

/** The unqualified names of a user table, in the plural and the singular forms that schema generators use. */
const USER_TABLES = new Set(['member', 'members', 'profile', 'profiles', 'user', 'users']);

/** Applies the class rules in precedence order: protected, then presence-only, then readable. */
function classifyColumn(
  facts: ColumnFacts,
  protectedFields: readonly ProtectedField[],
): { fieldClass: FieldClass; reason: string } {
  if (protectedFields.some((field) => namesColumn(field, facts))) {
    return { fieldClass: 'protected', reason: 'named by protected-fields' };
  }
  const personalHint = findHint(facts.column, PERSONAL_HINTS);
  if (personalHint !== undefined) {
    return { fieldClass: 'protected', reason: `name matches a personal-data hint (${personalHint})` };
  }
  const locationHint = findHint(facts.column, LOCATION_HINTS);
  if (locationHint !== undefined) {
    return { fieldClass: 'protected', reason: `name matches a location hint (${locationHint})` };
  }
  const match = findDominantMatch(facts);
  if (match !== undefined) {
    return { fieldClass: 'protected', reason: `${match.percent}% of scanned values match ${match.dataClass}` };
  }
  const base = getBaseType(facts.type);
  if (base === 'json' || base === 'jsonb') return { fieldClass: 'presence-only', reason: 'json field' };
  if (base === 'bytea') return { fieldClass: 'presence-only', reason: 'binary field' };
  if (isTextType(facts.type)) {
    const freeTextHint = findHint(facts.column, FREE_TEXT_HINTS);
    if (freeTextHint !== undefined) {
      return { fieldClass: 'presence-only', reason: `name matches a free-text hint (${freeTextHint})` };
    }
    if (facts.nonNull > 0 && facts.overLong / facts.nonNull >= 0.1) {
      const percent = Math.round((100 * facts.overLong) / facts.nonNull);
      return { fieldClass: 'presence-only', reason: `${percent}% of values are over 100 characters` };
    }
  }
  return { fieldClass: 'readable', reason: 'no rule marks it protected or presence-only' };
}

/** Returns the personal-data class that at least half of the scanned values match, with the share that matched. */
function findDominantMatch(facts: ColumnFacts): { dataClass: PersonalDataClass; percent: number } | undefined {
  if (facts.scanned === 0) return undefined;
  const ranked = PERSONAL_DATA_CLASSES.map((dataClass) => ({
    dataClass,
    count: facts.matches[dataClass] ?? 0,
  })).toSorted((a, b) => b.count - a.count);
  const top = ranked[0];
  if (top === undefined || top.count / facts.scanned < 0.5) return undefined;
  return { dataClass: top.dataClass, percent: Math.round((100 * top.count) / facts.scanned) };
}

/** Returns the first hint whose tokens match consecutive tokens of the column name, per `matchesHintToken`. */
function findHint(column: string, hints: readonly string[]): string | undefined {
  const tokens = tokenize(column);
  return hints.find((hint) => {
    const hintTokens = hint.split('_');
    return tokens.some((_token, start) =>
      hintTokens.every((part, offset) => matchesHintToken(tokens[start + offset] ?? '', part)),
    );
  });
}

/**
 * Returns the single-column primary key of the table, among those whose unqualified name is in `names`, that the most
 * foreign keys reference.
 */
function findKey(
  names: ReadonlySet<string>,
  primaryKeys: ReadonlyMap<string, readonly string[]>,
  foreignKeys: readonly ForeignKey[],
): { table: string; column: string } | null {
  const candidates = [...primaryKeys]
    .filter(([table, columns]) => names.has(getTableName(table)) && columns.length === 1)
    .map(([table, columns]) => ({ table, column: columns[0] ?? '' }))
    .map((key) => ({ key, count: listReferences(key, 'user', foreignKeys).length }))
    .toSorted((a, b) => b.count - a.count || a.key.table.localeCompare(b.key.table));
  return candidates[0]?.key ?? null;
}

/** Returns the unqualified name of a schema-qualified table. */
function getTableName(table: string): string {
  return table.slice(table.indexOf('.') + 1).toLowerCase();
}

/** Returns the columns whose foreign keys reference the key. */
function listReferences(
  key: { table: string; column: string } | null,
  kind: 'user' | 'account',
  foreignKeys: readonly ForeignKey[],
): Classification['keys']['references'] {
  if (key === null) return [];
  return foreignKeys
    .filter((foreign) => foreign.references.table === key.table && foreign.references.column === key.column)
    .map((foreign) => ({ table: foreign.table, column: foreign.column, key: kind }));
}

/**
 * Returns whether a name token is an identifier's: `id`, or a token that ends with `uid`, such as `uuid` or
 * `authuid`.
 */
function isIdentifierToken(token: string): boolean {
  return token === 'id' || token.endsWith('uid');
}

/**
 * Returns whether a name token matches a hint token: the same word, its plural in `s` or `es`, or, for a hint of five
 * or more letters, a compound that ends with it, such as `homephone`. A shorter hint matches only whole, so that `ip`
 * does not match `zip`.
 */
function matchesHintToken(token: string, hint: string): boolean {
  if ([hint, `${hint}s`, `${hint}es`].includes(token)) return true;
  return hint.length >= 5 && token.endsWith(hint);
}

/** Returns whether a `protected-fields` entry names the column, comparing names without case. */
function namesColumn(field: ProtectedField, facts: ColumnFacts): boolean {
  if (field.column !== facts.column.toLowerCase()) return false;
  if (field.table === undefined) return true;
  const table = facts.table.toLowerCase();
  return field.table === (field.table.includes('.') ? table : getTableName(table));
}

/** Splits a column name into lowercase tokens on underscores and camelCase boundaries. */
function tokenize(column: string): string[] {
  return column
    .replaceAll(/([a-z\d])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[_\W]+/)
    .filter((token) => token !== '');
}

// endregion | Helpers

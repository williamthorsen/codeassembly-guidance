import type { Classification, FieldClass, Profile } from '../dump-schemas.ts';

/** One column of the test catalog: its type, class, and whether it is an identifier. */
type CatalogColumn = [column: string, type: string, fieldClass: FieldClass, identifier: boolean];

const TABLES: Readonly<Record<string, readonly CatalogColumn[]>> = {
  'public.users': [
    ['id', 'bigint', 'readable', true],
    ['plan', 'text', 'readable', false],
    ['bio', 'text', 'presence-only', false],
    ['email', 'text', 'protected', false],
    ['score', 'integer', 'readable', false],
    ['created_at', 'timestamp with time zone', 'readable', false],
  ],
  'public.accounts': [
    ['id', 'bigint', 'readable', true],
    ['tier', 'text', 'readable', false],
    ['subscription', 'jsonb', 'presence-only', false],
  ],
  'public.memberships': [
    ['user_id', 'bigint', 'readable', true],
    ['account_id', 'bigint', 'readable', true],
    ['role', 'text', 'readable', false],
    ['login_alias', 'text', 'protected', false],
  ],
  'public.payments': [
    ['id', 'bigint', 'readable', true],
    ['user_id', 'bigint', 'readable', true],
    ['amount', 'numeric(12,2)', 'readable', false],
    ['price', 'money', 'readable', false],
    ['paid_at', 'timestamp with time zone', 'readable', false],
  ],
  'public.messages': [
    ['sender_id', 'bigint', 'readable', true],
    ['recipient_id', 'bigint', 'readable', true],
    ['sent_at', 'timestamp with time zone', 'readable', false],
  ],
};

/** Returns a confirmed classification of the test catalog, with the user and account keys and their references. */
export function buildCatalogClassification(overrides: Partial<Classification> = {}): Classification {
  return {
    source: 'app-dump',
    proposedAt: '2026-12-20T12:00:00.000Z',
    confirmed: { by: 'Dana', at: '2026-12-20T12:05:00.000Z' },
    fields: Object.entries(TABLES).flatMap(([table, columns]) =>
      columns.map(([column, , fieldClass, identifier]) => ({
        table,
        column,
        class: fieldClass,
        identifier,
        reason: 'test catalog',
      })),
    ),
    keys: {
      user: { table: 'public.users', column: 'id' },
      account: { table: 'public.accounts', column: 'id' },
      references: [
        { table: 'public.memberships', column: 'user_id', key: 'user' },
        { table: 'public.memberships', column: 'account_id', key: 'account' },
        { table: 'public.payments', column: 'user_id', key: 'user' },
        { table: 'public.messages', column: 'sender_id', key: 'user' },
        { table: 'public.messages', column: 'recipient_id', key: 'user' },
      ],
    },
    ...overrides,
  };
}

/** Returns a profile of the test catalog that records each column's type. */
export function buildCatalogProfile(): Profile {
  return {
    source: 'app-dump',
    profiledAt: '2026-12-20T12:00:00.000Z',
    tables: Object.entries(TABLES).map(([table, columns]) => ({
      table,
      defined: true,
      rows: 10,
      columns: columns.map(([column, type]) => ({ column, type, nullRate: 0, dateRange: null, lengths: null })),
    })),
  };
}

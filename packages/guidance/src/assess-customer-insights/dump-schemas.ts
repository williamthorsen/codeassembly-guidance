/**
 * The schemas of the files of a database-dump source: the profile and the field classification that `profile`
 * writes, and the aggregate plan that `aggregate` reads.
 */
import { z } from 'zod';

import { CURRENCY, ENTRY_ID, FIGURE_NAME, ISO_DATE, QUESTION_ID, SLUG, TEXT } from './schema-patterns.ts';

/** How an aggregate may read a field: its values, only whether it has a value, or nothing at all. */
export const FIELD_CLASSES = ['readable', 'presence-only', 'protected'] as const;

/** The buckets of a text field's length distribution, in characters. */
export const LENGTH_BUCKETS = ['0', '1-10', '11-50', '51-100', '101-500', '500+'] as const;

const COUNT = z.int().nonnegative();
const FIELD_REFERENCE = z.strictObject({ table: TEXT, column: TEXT });

/** How a test-account marker compares a field's text with its values, without regard to case. */
export const MARKER_MATCHES = ['equals', 'contains'] as const;

/**
 * A marker that identifies the product's own test accounts, which `inputs.md` declares: a field of a dump source and
 * the values that mark one.
 */
export const TestAccountMarkerSchema = z.strictObject({
  id: SLUG,
  source: SLUG,
  field: FIELD_REFERENCE,
  match: z.enum(MARKER_MATCHES),
  values: z.array(TEXT).min(1),
});

/** The filter operators that compare a field's value with one value of the spec. */
export const COMPARISON_OPS = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'] as const;

/** How a group-by reads its field: by value, by whether it has a value, or by the calendar month of a date. */
export const GROUP_MODES = ['value', 'presence', 'month'] as const;

const FILTER_VALUE = z.union([z.string(), z.number()]);

const FilterSchema = z.discriminatedUnion('op', [
  z.strictObject({ field: FIELD_REFERENCE, op: z.enum(COMPARISON_OPS), value: FILTER_VALUE }),
  z.strictObject({ field: FIELD_REFERENCE, op: z.literal('in'), value: z.array(FILTER_VALUE).min(1) }),
  z.strictObject({ field: FIELD_REFERENCE, op: z.enum(['present', 'absent']) }),
  z.strictObject({ field: FIELD_REFERENCE, op: z.enum(['length-lt', 'length-gte']), value: COUNT }),
]);

const MeasureSchema = z.union([
  z.strictObject({ name: FIGURE_NAME, counts: z.enum(['users', 'customers']) }),
  z.strictObject({ name: FIGURE_NAME, counts: z.literal('amount'), field: FIELD_REFERENCE, currency: CURRENCY }),
]);

const AggregateSchema = z
  .strictObject({
    id: QUESTION_ID,
    lens: TEXT,
    entry: ENTRY_ID.nullable(),
    area: SLUG.nullable(),
    text: TEXT,
    window: z.strictObject({ field: FIELD_REFERENCE, from: ISO_DATE.nullable(), to: ISO_DATE }),
    table: TEXT,
    joins: z.array(z.strictObject({ key: z.enum(['user', 'account']), from: FIELD_REFERENCE, to: FIELD_REFERENCE })),
    keys: z.strictObject({ user: FIELD_REFERENCE.optional(), account: FIELD_REFERENCE.optional() }).default({}),
    filters: z.array(FilterSchema),
    groupBy: z.array(z.strictObject({ field: FIELD_REFERENCE, by: z.enum(GROUP_MODES) })),
    measures: z.array(MeasureSchema).min(1),
  })
  .refine((aggregate) => aggregate.window.from === null || aggregate.window.from <= aggregate.window.to, {
    error: 'the window starts after it ends',
    path: ['window'],
  })
  .refine(
    (aggregate) => new Set(aggregate.measures.map((measure) => measure.name)).size === aggregate.measures.length,
    {
      error: 'two measures share a name',
      path: ['measures'],
    },
  );

/** The aggregates that `aggregate` computes from a dump source, each declared as a spec that the helper checks. */
export const AggregatePlanSchema = z
  .strictObject({ source: SLUG, aggregates: z.array(AggregateSchema).min(1) })
  .refine((plan) => new Set(plan.aggregates.map((aggregate) => aggregate.id)).size === plan.aggregates.length, {
    error: 'two aggregates share an ID',
    path: ['aggregates'],
  });

/** A dump's shape: per table, its row count and, per column, its type, null rate, date range, and text lengths. */
export const ProfileSchema = z.strictObject({
  source: TEXT,
  profiledAt: z.iso.datetime(),
  tables: z.array(
    z.strictObject({
      table: TEXT,
      defined: z.boolean(),
      rows: COUNT,
      columns: z.array(
        z.strictObject({
          column: TEXT,
          type: TEXT,
          nullRate: z.number().min(0).max(1),
          dateRange: z.strictObject({ min: TEXT, max: TEXT }).nullable(),
          lengths: z.record(z.enum(LENGTH_BUCKETS), COUNT).nullable(),
        }),
      ),
    }),
  ),
});

/** The class of each field, the proposed join keys, and the developer's confirmation, which later commands require. */
export const ClassificationSchema = z.strictObject({
  source: TEXT,
  proposedAt: z.iso.datetime(),
  confirmed: z.strictObject({ by: TEXT, at: z.iso.datetime() }).nullable(),
  fields: z.array(
    z.strictObject({
      table: TEXT,
      column: TEXT,
      class: z.enum(FIELD_CLASSES),
      identifier: z.boolean(),
      reason: TEXT,
    }),
  ),
  keys: z.strictObject({
    user: FIELD_REFERENCE.nullable(),
    account: FIELD_REFERENCE.nullable(),
    references: z.array(FIELD_REFERENCE.extend({ key: z.enum(['user', 'account']) })),
  }),
});

/**
 * How many accounts each test-account marker of a dump source matched, which `match-test-accounts` writes for the
 * classification checkpoint. It contains counts and marker IDs only.
 */
export const TestAccountsSchema = z.strictObject({
  source: TEXT,
  markers: z.array(z.strictObject({ id: SLUG, field: FIELD_REFERENCE, accounts: COUNT })),
  excluded: COUNT,
  unmatched: z.array(SLUG),
});

export type Aggregate = AggregatePlan['aggregates'][number];

export type AggregatePlan = z.infer<typeof AggregatePlanSchema>;

export type Classification = z.infer<typeof ClassificationSchema>;

export type ClassifiedField = Classification['fields'][number];

export type FieldClass = (typeof FIELD_CLASSES)[number];

export type FieldReference = z.infer<typeof FIELD_REFERENCE>;

export type Filter = z.infer<typeof FilterSchema>;

export type GroupMode = (typeof GROUP_MODES)[number];

/** The join keys of a classification. */
export type KeyKind = 'user' | 'account';

export type LengthBucket = (typeof LENGTH_BUCKETS)[number];

export type Measure = z.infer<typeof MeasureSchema>;

export type Profile = z.infer<typeof ProfileSchema>;

export type TestAccountMarker = z.infer<typeof TestAccountMarkerSchema>;

export type TestAccounts = z.infer<typeof TestAccountsSchema>;

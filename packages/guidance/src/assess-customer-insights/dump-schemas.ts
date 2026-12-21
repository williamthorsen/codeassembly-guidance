/**
 * The schemas of the files that `profile` writes for a database-dump source: its profile and its field
 * classification.
 */
import { z } from 'zod';

/** How an aggregate may read a field: its values, only whether it has a value, or nothing at all. */
export const FIELD_CLASSES = ['readable', 'presence-only', 'protected'] as const;

/** The buckets of a text field's length distribution, in characters. */
export const LENGTH_BUCKETS = ['0', '1-10', '11-50', '51-100', '101-500', '500+'] as const;

const TEXT = z.string().trim().min(1);
const COUNT = z.int().nonnegative();
const FIELD_REFERENCE = z.strictObject({ table: TEXT, column: TEXT });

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

export type Classification = z.infer<typeof ClassificationSchema>;

export type ClassifiedField = Classification['fields'][number];

export type FieldClass = (typeof FIELD_CLASSES)[number];

export type LengthBucket = (typeof LENGTH_BUCKETS)[number];

export type Profile = z.infer<typeof ProfileSchema>;

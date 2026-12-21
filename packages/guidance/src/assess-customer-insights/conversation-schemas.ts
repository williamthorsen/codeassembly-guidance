/**
 * The schemas of the files of a support-conversation source: each line of `conversations.jsonl` and the
 * `preparation.json` record that `prepare-conversations` writes.
 */
import { z } from 'zod';

import { ISO_DATE, SLUG, TEXT } from './schema-patterns.ts';

/** Who wrote a message: the customer, a staff member, or an automated agent. */
export const MESSAGE_ROLES = ['customer', 'staff', 'automated'] as const;

export type MessageRole = (typeof MESSAGE_ROLES)[number];

/** How the conversations were selected: all of the population, or a sample in proportion per calendar month. */
export const SAMPLE_METHODS = ['whole', 'stratified-by-month'] as const;

const COUNT = z.int().nonnegative();
const MONTH = z.string().regex(/^\d{4}-\d{2}$/, 'expected a month, YYYY-MM');

/** A part type as a key of a count; a part type of the export that is not snake_case is counted under `other`. */
const PART_TYPE = z.string().regex(/^[a-z_]+$/, 'expected a snake_case part type');

/** One line of `conversations.jsonl`: a sampled conversation, redacted, with a run-local ID. */
export const ConversationLineSchema = z.strictObject({
  id: z.string().regex(/^C\d{4,}$/, 'expected a run-local conversation ID such as C0001'),
  startedAt: z.iso.datetime(),
  subject: TEXT.nullable(),
  truncated: z.boolean(),
  messages: z.array(z.strictObject({ role: z.enum(MESSAGE_ROLES), at: z.iso.datetime(), text: TEXT })).min(1),
});

export type ConversationLine = z.infer<typeof ConversationLineSchema>;

/**
 * The record of how `prepare-conversations` selected and redacted the conversations, without any text of the
 * export.
 */
export const PreparationSchema = z.strictObject({
  source: SLUG,
  format: z.literal('intercom-conversations'),
  window: z.strictObject({ from: ISO_DATE, to: ISO_DATE }),
  population: COUNT,
  leftOut: z.strictObject({ outsideWindow: COUNT, withoutCustomerMessage: COUNT }),
  sample: z.strictObject({
    size: COUNT,
    method: z.enum(SAMPLE_METHODS),
    seed: TEXT,
    months: z.array(z.strictObject({ month: MONTH, population: COUNT, selected: COUNT })),
  }),
  redactions: z.strictObject({
    email: COUNT,
    'ip-address': COUNT,
    'payment-card': COUNT,
    phone: COUNT,
    name: z.strictObject({ customer: COUNT, staff: COUNT }),
  }),
  messages: z.strictObject({
    kept: z.record(PART_TYPE, COUNT),
    leftOut: z.record(PART_TYPE, COUNT),
    unrecognisedAuthor: COUNT,
  }),
  skippedObjects: COUNT,
  repeatedConversations: COUNT,
  truncated: COUNT,
  atPartLimit: COUNT,
  preparedAt: z.iso.datetime(),
});

export type Preparation = z.infer<typeof PreparationSchema>;

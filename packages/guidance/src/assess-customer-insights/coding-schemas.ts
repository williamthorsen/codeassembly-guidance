/**
 * The schemas of the files that code a support source's conversations into themes: the coding assignments, the
 * codebook, a batch's codings, and the theme file.
 */
import { z } from 'zod';

import { SAMPLE_METHODS } from './conversation-schemas.ts';
import { CONVERSATION_ID, SLUG, TEXT } from './schema-patterns.ts';

/**
 * What a theme names: something that failed or blocked the customer, something that the customer was trying to do, or
 * a change that the customer asks for.
 */
export const THEME_KINDS = ['problem', 'task', 'request'] as const;

/** Who coded a batch: the first coder, whose codings are counted, or the second, whose codings measure agreement. */
export const CODERS = ['first', 'second'] as const;

export type Coder = (typeof CODERS)[number];

const COUNT = z.int().nonnegative();
const BATCH_NUMBER = z.int().positive();
const THEME_ID = z.string().regex(/^T\d{2,}$/, 'expected a theme ID such as T01');
const VERSION = z.int().positive();
const SHA256 = z.string().regex(/^[\da-f]{64}$/, 'expected a hex SHA-256 digest');
const PERCENT = z.number().min(0).max(100);
const KAPPA = z.number().min(-1).max(1).nullable();
const AGREEMENT = PERCENT.nullable();

const BatchSchema = z.strictObject({ batch: BATCH_NUMBER, conversations: z.array(CONVERSATION_ID).min(1) });

/** The record of how `plan-coding` split a source's prepared conversations among the pilot and the coders' batches. */
export const CodingAssignmentsSchema = z.strictObject({
  seed: TEXT,
  conversationsDigest: SHA256,
  batchSize: z.int().positive(),
  pilot: z.array(CONVERSATION_ID).min(1),
  first: z.array(BatchSchema).min(1),
  second: z.array(BatchSchema).min(1),
  sharedExcludesPilot: z.boolean(),
});

export type CodingAssignments = z.infer<typeof CodingAssignmentsSchema>;

const ThemeSchema = z.strictObject({
  id: THEME_ID,
  name: TEXT,
  kind: z.enum(THEME_KINDS),
  area: SLUG.nullable(),
  definition: TEXT,
  includes: TEXT,
  excludes: TEXT,
});

export type Theme = z.infer<typeof ThemeSchema>;

/** The themes that the coders apply, each with a feature area of the run or `null`. */
export const CodebookSchema = z.strictObject({
  version: VERSION,
  themes: z
    .array(ThemeSchema)
    .min(1)
    .refine((themes) => new Set(themes.map((theme) => theme.id)).size === themes.length, {
      error: 'two themes share an ID',
    })
    .refine((themes) => new Set(themes.map((theme) => theme.name.toLowerCase())).size === themes.length, {
      error: 'two themes share a name',
    }),
});

export type Codebook = z.infer<typeof CodebookSchema>;

/**
 * One coder's codings of one batch: per conversation, whether it is a customer conversation, and each theme that
 * applies with one excerpt, or none.
 */
export const CodingsSchema = z.strictObject({
  coder: z.enum(CODERS),
  batch: BATCH_NUMBER,
  codebookVersion: VERSION,
  conversations: z.array(
    z.strictObject({
      id: CONVERSATION_ID,
      customerConversation: z.boolean(),
      themes: z.array(z.strictObject({ theme: THEME_ID, excerpt: TEXT })),
    }),
  ),
});

export type Codings = z.infer<typeof CodingsSchema>;

const CellsSchema = z.strictObject({ both: COUNT, firstOnly: COUNT, secondOnly: COUNT, neither: COUNT });

/**
 * The theme file: the conversations that the first coder coded with each theme, read against the customer
 * conversations, beside the sample and the population, and the second coder's agreement on the shared subset.
 */
export const ThemesSchema = z.strictObject({
  source: SLUG,
  codebookVersion: VERSION,
  population: COUNT,
  sample: z.strictObject({ size: COUNT, method: z.enum(SAMPLE_METHODS) }),
  coded: COUNT,
  notCustomer: COUNT,
  customerConversations: COUNT,
  withoutTheme: COUNT,
  themes: z.array(
    z.strictObject({
      id: THEME_ID,
      name: TEXT,
      kind: z.enum(THEME_KINDS),
      area: SLUG.nullable(),
      conversations: COUNT,
      percentOfCustomer: PERCENT,
      excerpts: z.array(z.strictObject({ conversation: CONVERSATION_ID, text: TEXT })),
    }),
  ),
  agreement: z.strictObject({
    sharedSize: COUNT,
    sharedExcludesPilot: z.boolean(),
    sharedInRevision: COUNT,
    customerConversation: z.strictObject({ ...CellsSchema.shape, percentAgreement: AGREEMENT, kappa: KAPPA }),
    themeBase: COUNT,
    overall: z.strictObject({ ...CellsSchema.shape, percentAgreement: AGREEMENT, kappa: KAPPA }),
    themes: z.array(z.strictObject({ id: THEME_ID, ...CellsSchema.shape, percentAgreement: AGREEMENT, kappa: KAPPA })),
  }),
  talliedAt: z.iso.datetime(),
});

export type Themes = z.infer<typeof ThemesSchema>;

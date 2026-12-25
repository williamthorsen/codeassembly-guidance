/** The schemas of the files that a customer-insights run writes, by the kind that `validate` and `schema` take. */
import { z } from 'zod';

import { CodebookSchema, CodingAssignmentsSchema, CodingsSchema, ThemesSchema } from './coding-schemas.ts';
import { PreparationSchema } from './conversation-schemas.ts';
import {
  AggregatePlanSchema,
  ClassificationSchema,
  ProfileSchema,
  TestAccountMarkerSchema,
  TestAccountsSchema,
} from './dump-schemas.ts';
import { ReportNotesSchema } from './report-notes-schemas.ts';
import { CURRENCY, ENTRY_ID, FIGURE_NAME, FINDING_ID, ISO_DATE, QUESTION_ID, SLUG, TEXT } from './schema-patterns.ts';

export const COUNTS = ['customers', 'users'] as const;

/** The `counts` values that a `unit` may not repeat, because each has a shape of its own. */
const RESERVED_UNITS: ReadonlySet<string> = new Set([...COUNTS, 'amount', 'other']);

export const CONTEXT_ITEMS = [
  'research-questions',
  'business-model',
  'window',
  'sources',
  'terms-and-consent',
  'protected-fields',
  'metric-definitions',
] as const;

export const CONTEXT_SOURCES = ['ticket', 'developer', 'brief', 'open-question'] as const;

export const DISPOSITIONS = ['confirmed', 'rejected', 'changed'] as const;

export const FLAG_KINDS = [
  'unanswered',
  'figure-missing',
  'window-unstated',
  'window-mismatch',
  'definitions-unstated',
  'filters-unstated',
  'counts-unstated',
  'counts-differ',
  'currency-unstated',
  'currency-differs',
  'totals-do-not-reconcile',
] as const;

export const IMPACT_LEVELS = ['high', 'medium', 'low'] as const;

export const REFUTATION_TESTS = [
  'confounders',
  'small-samples',
  'survivorship-bias',
  'seasonality',
  'customers-and-users',
  'source-coverage',
] as const;

/** What a source records, which decides the lens entries that it can answer. */
export const SOURCE_DOMAINS = ['application', 'billing', 'support'] as const;

/** How the run reaches a source: it reads a file itself, or the developer relays its questions and answers. */
export const SOURCE_KINDS = ['file', 'relay'] as const;

/**
 * How a file source is encoded, named for the tool that produced it: a `pg_dump` plain-SQL file, a `pg_dump` archive,
 * a directory of Intercom conversation objects, or a file that the run sets aside.
 */
export const SOURCE_FORMATS = ['postgres-plain', 'postgres-archive', 'intercom-conversations', 'other'] as const;

/** The prefix of the question IDs that ask a relay source what it records. A lens never uses it. */
export const SOURCE_QUESTION_PREFIX = 'SRC';

export const STAGE_NUMBERS = ['0', '1', '2', '3', '4', '5', '6'] as const;

export const STRENGTHS = ['strong', 'moderate', 'weak'] as const;

const FIGURE_REFERENCE = z
  .string()
  .regex(/^[A-Z]{2,}-\d+-\d{2}\.[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a figure reference such as RC-1-03.paying');

/** A stated unit other than customers, users, or an amount, such as `subscriptions`. */
const UNIT = SLUG.refine((unit) => !RESERVED_UNITS.has(unit), {
  error: 'expected a unit other than customers, users, amount, and other, each of which is a counts value',
});

const WindowSchema = z.strictObject({ from: ISO_DATE, to: ISO_DATE });

/**
 * A figure that a plan expects: a count of customers or users, an amount of money in one currency, or a count in
 * another stated unit.
 */
const ExpectedFigureSchema = z.union([
  z.strictObject({ name: FIGURE_NAME, counts: z.enum(COUNTS) }),
  z.strictObject({ name: FIGURE_NAME, counts: z.literal('amount'), currency: CURRENCY }),
  z.strictObject({ name: FIGURE_NAME, counts: z.literal('other'), unit: UNIT }),
]);

/** A transcribed figure, with `null` for a unit or a currency that the source did not state. */
const AnswerFigureSchema = z.union([
  z.strictObject({ name: FIGURE_NAME, value: z.number(), counts: z.enum(COUNTS).nullable() }),
  z.strictObject({ name: FIGURE_NAME, value: z.number(), counts: z.literal('amount'), currency: CURRENCY.nullable() }),
  z.strictObject({ name: FIGURE_NAME, value: z.number(), counts: z.literal('other'), unit: UNIT }),
]);

const TABLE_LABELS = z
  .array(TEXT)
  .min(1)
  .refine((labels) => new Set(labels).size === labels.length, { error: 'two labels of a table are the same' });

const TableFields = {
  name: FIGURE_NAME,
  rows: TABLE_LABELS,
  columns: TABLE_LABELS,
  values: z.array(z.array(z.number().nullable())),
};

/**
 * A transcribed table in one unit: `values` has one list per row label, each with one cell per column label, and `null`
 * for a cell that the source left empty. A series with one dimension is a table with one column.
 */
const AnswerTableSchema = z
  .union([
    z.strictObject({ ...TableFields, counts: z.enum(COUNTS).nullable() }),
    z.strictObject({ ...TableFields, counts: z.literal('amount'), currency: CURRENCY.nullable() }),
    z.strictObject({ ...TableFields, counts: z.literal('other'), unit: UNIT }),
  ])
  .refine(
    (table) =>
      table.values.length === table.rows.length && table.values.every((row) => row.length === table.columns.length),
    { error: 'a table has one list of values per row label, each with one cell per column label', path: ['values'] },
  );

const ContextItemSchema = z
  .strictObject({
    value: TEXT.nullable(),
    source: z.enum(CONTEXT_SOURCES),
    openQuestion: z.strictObject({ source: SLUG, question: QUESTION_ID }).nullable().default(null),
  })
  .refine((item) => (item.source === 'open-question') === (item.openQuestion !== null), {
    error: 'an open-question item names its openQuestion, and only such an item does',
  })
  .refine((item) => item.source === 'open-question' || item.value !== null, {
    error: 'an item settled by the ticket, the developer, or the brief has a value',
  });

/** A feature area of the product, with the dump tables that record its use, which the developer confirms. */
const FeatureAreaSchema = z.strictObject({ id: SLUG, name: TEXT, tables: z.array(TEXT).default([]) });

/**
 * The YAML block of `inputs.md`: the required context, each item with its source, the run's settings, the feature
 * areas, and the test-account markers.
 */
export const InputsSchema = z.strictObject({
  ticket: TEXT,
  lenses: z.array(TEXT).min(1),
  sampleThreshold: z.int().positive(),
  sources: z
    .array(
      z
        .strictObject({
          id: SLUG,
          kind: z.enum(SOURCE_KINDS),
          domain: z.enum(SOURCE_DOMAINS),
          name: TEXT,
          access: TEXT,
          format: z.enum(SOURCE_FORMATS).optional(),
        })
        .refine((source) => source.kind === 'file' || source.format === undefined, {
          error: 'only a file source has a format',
          path: ['format'],
        }),
    )
    .min(1),
  context: z.strictObject({
    'research-questions': ContextItemSchema,
    'business-model': ContextItemSchema,
    window: ContextItemSchema,
    sources: ContextItemSchema,
    'terms-and-consent': ContextItemSchema,
    'protected-fields': ContextItemSchema,
    'metric-definitions': ContextItemSchema,
  }),
  featureAreas: z
    .array(FeatureAreaSchema)
    .default([])
    .refine((areas) => new Set(areas.map((area) => area.id)).size === areas.length, {
      error: 'two feature areas share an ID',
    }),
  testAccounts: z
    .array(TestAccountMarkerSchema)
    .default([])
    .refine((markers) => new Set(markers.map((marker) => marker.id)).size === markers.length, {
      error: 'two test-account markers share an ID',
    }),
});

export type FeatureArea = z.infer<typeof FeatureAreaSchema>;

export type Inputs = z.infer<typeof InputsSchema>;

export type InputSource = Inputs['sources'][number];

/** One round's question plan for one relay source. */
export const QuestionPlanSchema = z.strictObject({
  source: SLUG,
  round: z.int().positive(),
  questions: z
    .array(
      z
        .strictObject({
          id: QUESTION_ID,
          lens: TEXT,
          entry: ENTRY_ID.nullable(),
          text: TEXT,
          follows: QUESTION_ID.nullable(),
          addresses: z.enum(FLAG_KINDS).nullable(),
          window: WindowSchema,
          expected: z.array(ExpectedFigureSchema),
        })
        .refine((question) => (question.follows === null) === (question.addresses === null), {
          error: 'a follow-up names the flag kind that it addresses, and only a follow-up does',
        }),
    )
    .min(1),
  reconcile: z.array(
    z.strictObject({
      id: SLUG,
      total: FIGURE_REFERENCE,
      parts: z.array(FIGURE_REFERENCE).min(1),
      tolerance: z.number().nonnegative().default(0),
    }),
  ),
});

/** One round's transcribed answers: what the source stated, with `null` for anything that it did not state. */
export const AnswersSchema = z.strictObject({
  answers: z.array(
    z
      .strictObject({
        id: QUESTION_ID,
        status: z.enum(['answered', 'declined', 'unanswered']),
        window: WindowSchema.nullable(),
        definitions: TEXT.nullable(),
        filters: TEXT.nullable(),
        figures: z.array(AnswerFigureSchema),
        tables: z.array(AnswerTableSchema).default([]),
      })
      .refine((answer) => new Set(answer.figures.map((figure) => figure.name)).size === answer.figures.length, {
        error: 'two figures of one answer share a name',
        path: ['figures'],
      })
      .refine(
        (answer) =>
          new Set([...answer.figures, ...answer.tables].map((item) => item.name)).size ===
          new Set(answer.figures.map((figure) => figure.name)).size + answer.tables.length,
        {
          error: 'a table of one answer shares its name with a figure or another table',
          path: ['tables'],
        },
      ),
  ),
});

/**
 * The routing of each lens entry to the run's sources, which `coverage` writes: the relay sources that a plan asks, the
 * file sources that the run reads, and the file sources whose format the helper cannot read.
 */
export const CoverageSchema = z.strictObject({
  entries: z.array(
    z.strictObject({
      id: ENTRY_ID,
      lens: TEXT,
      name: TEXT,
      domains: z.array(z.enum(SOURCE_DOMAINS)).min(1),
      relay: z.array(SLUG),
      file: z.array(SLUG),
      setAside: z.array(SLUG),
    }),
  ),
});

/** One round's answer flags, which `check-answers` writes. */
export const FlagsSchema = z.strictObject({
  flags: z.array(
    z.strictObject({
      question: QUESTION_ID,
      kind: z.enum(FLAG_KINDS),
      detail: TEXT,
      closedBy: QUESTION_ID.nullable(),
    }),
  ),
});

/**
 * A finding's metric: a count of customers or users, an amount of money in one currency, with `of` naming the
 * customers or users whose money it is, or a count in another stated unit.
 */
const MetricSchema = z.union([
  z.strictObject({ name: TEXT, counts: z.enum(COUNTS), window: WindowSchema, value: TEXT }),
  z.strictObject({ name: TEXT, counts: z.literal('other'), unit: UNIT, window: WindowSchema, value: TEXT }),
  z.strictObject({
    name: TEXT,
    counts: z.literal('amount'),
    currency: CURRENCY,
    of: z.enum(COUNTS),
    window: WindowSchema,
    value: TEXT,
  }),
]);

export type Metric = z.infer<typeof MetricSchema>;

/**
 * What a finding cites of an answer: a named figure, or a table, whole, by one row, by one column, or, with both, by
 * one cell.
 */
const EvidenceSchema = z.union([
  z.strictObject({ source: SLUG, question: QUESTION_ID, figure: FIGURE_NAME }),
  z.strictObject({
    source: SLUG,
    question: QUESTION_ID,
    table: FIGURE_NAME,
    row: TEXT.optional(),
    column: TEXT.optional(),
  }),
]);

export type Evidence = z.infer<typeof EvidenceSchema>;

const FindingSchema = z.strictObject({
  id: FINDING_ID,
  lens: TEXT,
  claim: TEXT,
  metric: MetricSchema,
  evidence: z.array(EvidenceSchema).min(1),
  strength: z.enum(STRENGTHS),
  impact: z.strictObject({ question: TEXT, level: z.enum(IMPACT_LEVELS) }),
  testsConsidered: z.array(z.strictObject({ test: z.enum(REFUTATION_TESTS), result: TEXT })),
  nextStep: TEXT,
});

export type Finding = z.infer<typeof FindingSchema>;

/** One lens's findings, and the entries of the lens that the answers could not test, each with what is missing. */
export const LensFindingsSchema = z.strictObject({
  lens: TEXT,
  findings: z.array(FindingSchema),
  untested: z
    .array(z.strictObject({ entry: ENTRY_ID, missing: TEXT }))
    .default([])
    .refine((untested) => new Set(untested.map((item) => item.entry)).size === untested.length, {
      error: 'two untested items name one entry',
    }),
});

/** The merged findings, each listing the lens findings that it joins. */
export const FindingsSchema = z.strictObject({
  findings: z.array(FindingSchema.extend({ sources: z.array(FINDING_ID).min(1) })),
});

export type MergedFinding = z.infer<typeof FindingsSchema>['findings'][number];

/** The refuter's tests, verdict, and evidence strength for each finding. */
export const RefutationSchema = z.strictObject({
  refutations: z.array(
    z.strictObject({
      finding: FINDING_ID,
      tests: z.array(
        z.strictObject({
          test: z.enum(REFUTATION_TESTS),
          result: z.enum(['passes', 'fails', 'not-applied']),
          argument: TEXT,
        }),
      ),
      verdict: z.enum(['upheld', 'disputed']),
      strength: z.enum(STRENGTHS),
      argument: TEXT,
    }),
  ),
});

const ChangeFields = {
  strength: z.enum(STRENGTHS).optional(),
  impact: z.enum(IMPACT_LEVELS).optional(),
  claim: TEXT.optional(),
};

/** Requires a changed disposition to change the evidence strength, the impact, or the claim. */
function hasChange(entry: {
  disposition: string;
  strength?: string | undefined;
  impact?: string | undefined;
  claim?: string | undefined;
}): boolean {
  return (
    entry.disposition !== 'changed' || [entry.strength, entry.impact, entry.claim].some((value) => value !== undefined)
  );
}

/** The run's recommended disposition of each finding. */
export const RecommendationsSchema = z.strictObject({
  recommendations: z.array(
    z
      .strictObject({ finding: FINDING_ID, disposition: z.enum(DISPOSITIONS), reason: TEXT, ...ChangeFields })
      .refine(hasChange, { error: 'a changed disposition sets strength, impact, or claim' }),
  ),
});

/** The developer's disposition of each finding. */
export const DispositionsSchema = z.strictObject({
  reviewer: TEXT,
  dispositions: z.array(
    z
      .strictObject({
        finding: FINDING_ID,
        disposition: z.enum(DISPOSITIONS),
        reason: TEXT,
        asRecommended: z.boolean(),
        ...ChangeFields,
      })
      .refine(hasChange, { error: 'a changed disposition sets strength, impact, or claim' }),
  ),
});

/** The run record: the brief's version, the stage clock, each ingestion, and the report. */
export const RunRecordSchema = z.strictObject({
  briefVersion: z.int().positive(),
  createdAt: z.iso.datetime(),
  stages: z.partialRecord(
    z.enum(STAGE_NUMBERS),
    z.strictObject({ start: z.iso.datetime(), end: z.iso.datetime().optional() }),
  ),
  report: z.strictObject({ path: TEXT, template: TEXT, renderedAt: z.iso.datetime() }).optional(),
});

export type RunRecord = z.infer<typeof RunRecordSchema>;

/** The file kinds that `validate` and `schema` take. */
export const FILE_KINDS = {
  'aggregate-plan': AggregatePlanSchema,
  answers: AnswersSchema,
  classification: ClassificationSchema,
  codebook: CodebookSchema,
  'coding-assignments': CodingAssignmentsSchema,
  codings: CodingsSchema,
  coverage: CoverageSchema,
  dispositions: DispositionsSchema,
  findings: FindingsSchema,
  flags: FlagsSchema,
  inputs: InputsSchema,
  'lens-findings': LensFindingsSchema,
  preparation: PreparationSchema,
  profile: ProfileSchema,
  'question-plan': QuestionPlanSchema,
  recommendations: RecommendationsSchema,
  refutation: RefutationSchema,
  'report-notes': ReportNotesSchema,
  'test-accounts': TestAccountsSchema,
  themes: ThemesSchema,
} as const;

export type FileKind = keyof typeof FILE_KINDS;

export type Answers = z.infer<typeof AnswersSchema>;

export type Coverage = z.infer<typeof CoverageSchema>;

export type Dispositions = z.infer<typeof DispositionsSchema>;

export type Flag = z.infer<typeof FlagsSchema>['flags'][number];

export type QuestionPlan = z.infer<typeof QuestionPlanSchema>;

export type SourceDomain = (typeof SOURCE_DOMAINS)[number];

export type SourceFormat = (typeof SOURCE_FORMATS)[number];

export type Recommendations = z.infer<typeof RecommendationsSchema>;

export type Refutation = z.infer<typeof RefutationSchema>['refutations'][number];

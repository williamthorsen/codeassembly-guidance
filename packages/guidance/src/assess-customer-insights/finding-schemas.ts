/** The schemas of a customer-insights run's findings: each lens's, the merged ones, and the refuter's tests of them. */
import { z } from 'zod';

import {
  CONVERSATION_ID,
  CURRENCY,
  ENTRY_ID,
  FIGURE_NAME,
  FINDING_ID,
  QUESTION_ID,
  SLUG,
  TEXT,
  THEME_ID,
} from './schema-patterns.ts';
import { COUNTS, IMPACT_LEVELS, PAYERS, REFUTATION_TESTS, STRENGTHS, UNIT, WindowSchema } from './schemas.ts';

/**
 * A finding's metric: a count of customers, users, or conversations, an amount of money in one currency, with `of`
 * naming the customers or users whose money it is, or a count in another stated unit.
 */
const MetricSchema = z.union([
  z.strictObject({ name: TEXT, counts: z.enum(COUNTS), window: WindowSchema, value: TEXT }),
  z.strictObject({ name: TEXT, counts: z.literal('other'), unit: UNIT, window: WindowSchema, value: TEXT }),
  z.strictObject({
    name: TEXT,
    counts: z.literal('amount'),
    currency: CURRENCY,
    of: z.enum(PAYERS),
    window: WindowSchema,
    value: TEXT,
  }),
]);

export type Metric = z.infer<typeof MetricSchema>;

/** Evidence that cites a figure of an answered question or aggregate. */
const FigureEvidenceSchema = z.strictObject({ source: SLUG, question: QUESTION_ID, figure: FIGURE_NAME });

/**
 * Evidence that cites a table of an answered question: whole, by one row, by one column, or, with both, by one cell.
 */
const TableEvidenceSchema = z.strictObject({
  source: SLUG,
  question: QUESTION_ID,
  table: FIGURE_NAME,
  row: TEXT.optional(),
  column: TEXT.optional(),
});

/** Evidence that cites a theme of a support source's theme file and quotes excerpts of it, one per conversation. */
const ThemeEvidenceSchema = z.strictObject({
  source: SLUG,
  theme: THEME_ID,
  excerpts: z
    .array(z.strictObject({ conversation: CONVERSATION_ID, text: TEXT }))
    .min(1)
    .refine((excerpts) => new Set(excerpts.map((excerpt) => excerpt.conversation)).size === excerpts.length, {
      error: 'two excerpts quote one conversation',
    }),
});

export type FigureEvidence = z.infer<typeof FigureEvidenceSchema>;

export type TableEvidence = z.infer<typeof TableEvidenceSchema>;

export type ThemeEvidence = z.infer<typeof ThemeEvidenceSchema>;

export type Evidence = FigureEvidence | TableEvidence | ThemeEvidence;

/** Returns whether an evidence item cites a theme rather than a part of an answer. */
export function isThemeEvidence(item: Evidence): item is ThemeEvidence {
  return 'theme' in item;
}

const FindingSchema = z.strictObject({
  id: FINDING_ID,
  lens: TEXT,
  claim: TEXT,
  meaning: TEXT,
  metric: MetricSchema,
  evidence: z.array(z.union([FigureEvidenceSchema, TableEvidenceSchema, ThemeEvidenceSchema])).min(1),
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

/** The dimensions that two sources share, along which a second source is compared with a finding. */
export const COMPARISON_DIMENSIONS = ['feature-area', 'period', 'plan'] as const;

/** What a source that a finding does not cite shows about the finding. */
export const SECOND_SOURCE_RESULTS = ['supports', 'contradicts', 'cannot-test'] as const;

/** A theme of a theme file that a second-source result cites for its count, without an excerpt. */
const ThemeReferenceSchema = z.strictObject({ source: SLUG, theme: THEME_ID });

const SecondSourceEvidenceSchema = z.union([FigureEvidenceSchema, TableEvidenceSchema, ThemeReferenceSchema]);

export type ThemeReference = z.infer<typeof ThemeReferenceSchema>;

export type SecondSourceEvidence = z.infer<typeof SecondSourceEvidenceSchema>;

/**
 * What the sources that a finding does not cite show about it. A result that supports or contradicts names the
 * dimension of the comparison with its value, such as a feature area's ID, and cites what it read of the second
 * source; the argument of `cannot-test` states what a second source would need to record.
 */
const SecondSourceSchema = z.discriminatedUnion('result', [
  z.strictObject({
    result: z.enum(SECOND_SOURCE_RESULTS).exclude(['cannot-test']),
    dimension: z.enum(COMPARISON_DIMENSIONS),
    value: TEXT,
    evidence: z.array(SecondSourceEvidenceSchema).min(1),
    argument: TEXT,
  }),
  z.strictObject({ result: z.literal('cannot-test'), argument: TEXT }),
]);

export type SecondSource = z.infer<typeof SecondSourceSchema>;

/** The refuter's tests, verdict, evidence strength, and second-source result for each finding. */
export const RefutationSchema = z.strictObject({
  refutations: z.array(
    z
      .strictObject({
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
        secondSource: SecondSourceSchema,
      })
      .refine((entry) => entry.secondSource.result !== 'contradicts' || entry.verdict === 'disputed', {
        error: 'a finding that a second source contradicts is disputed',
        path: ['verdict'],
      }),
  ),
});

export type Refutation = z.infer<typeof RefutationSchema>['refutations'][number];

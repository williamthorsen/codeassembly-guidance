/**
 * The documents of the merge and match stages and of the reviewer's additions: the merged items, `merged.json`,
 * `match.json`, `added.json`, the additions file, and their run-record sections.
 */
import { z } from 'zod';

import {
  CONFIDENCES,
  LocationsSchema,
  PositionSchema,
  ScoreSchema,
  SEVERITIES,
  startsAtPrimary,
} from './input-schemas.ts';
import { CountSchema } from './schemas.ts';

const MergeDecisionsSchema = z.strictObject({
  join: z.array(z.array(z.string().min(1))),
  keepApart: z.array(z.array(z.string().min(1))),
});

/**
 * One item of `merged.json`: the findings, from any lens or batch, that report one flaw at one location or several, or
 * the observation that `match` carries from an earlier finding that no lens reported. An item of `added.json` has the
 * same shape, with the reviewer's addition in place of lens sources.
 */
export const MergedItemObjectSchema = z.strictObject({
  id: z.string().regex(/^M\d{2,}$/),
  label: z.string().min(1),
  labels: z.array(z.string().min(1)),
  sources: z.array(z.string().min(1)).describe('Each lens finding of the item; empty for a carried or added item.'),
  severities: z.array(
    z.strictObject({
      likelihood: ScoreSchema,
      impact: ScoreSchema,
      severity: z.enum(SEVERITIES),
      condition: z.string().min(1).nullable(),
      sources: z
        .array(z.string().min(1))
        .describe('The lens findings that score the item so; empty when carried or added.'),
    }),
  ),
  file: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive().nullable(),
  locations: LocationsSchema.optional().describe(
    'Every location of the flaw, the primary location first, each with the lens findings that report it there.',
  ),
  flaw: z.string().min(1),
  confidence: z.enum(CONFIDENCES),
  seenInPassing: z.boolean(),
  closedFlows: z
    .array(
      z.strictObject({
        flow: z.string().min(1),
        report: z.string().min(1),
        outcome: z.string().min(1),
        from: z.array(
          z.strictObject({
            finding: z.string().min(1),
            likelihood: ScoreSchema,
            impact: ScoreSchema,
            condition: z.string().min(1).nullable(),
          }),
        ),
      }),
    )
    .optional()
    .describe(
      'The untraced flows on which the item depended and that a closing read closed, each with the scores that the read replaced; absent when none did.',
    ),
  carried: z
    .strictObject({
      finding: z.string().regex(/^M\d{2,}$/),
      lens: z.string().min(1).describe("The lens file, relative to the brief's directory, as a lens report names it."),
      entry: z.string().min(1),
      attackPath: z.string().min(1),
      fix: z.string().min(1),
    })
    .optional()
    .describe('The earlier finding that `match` carried into the item, with its evidence; absent from a lens item.'),
  added: z
    .strictObject({
      reviewer: z.string().trim().min(1),
      round: z.number().int().positive().describe('The `add` call that added the item, counted from 1.'),
      reason: z.string().trim().min(1).describe('How the reviewer found the flaw.'),
      lens: z.string().min(1).describe("The lens file, relative to the brief's directory."),
      entry: z.string().min(1),
      attackPath: z.string().min(1),
      fix: z.string().min(1),
    })
    .optional()
    .describe('The reviewer who added the item at stage 5, with its evidence; absent from a lens or carried item.'),
});

export const MergedItemSchema = MergedItemObjectSchema.superRefine((item, context) => {
  const hasSources = item.sources.length > 0 && item.severities.every(({ sources }) => sources.length > 0);
  const isWithoutLens = item.carried !== undefined || item.added !== undefined;
  if (isWithoutLens === hasSources) {
    context.addIssue({ code: 'custom', path: ['sources'], message: 'only a carried or added item has no sources' });
  }
  if (item.carried !== undefined && item.added !== undefined) {
    context.addIssue({ code: 'custom', path: ['added'], message: 'an item is carried or added, not both' });
  }
  if (item.locations !== undefined && !startsAtPrimary(item.locations, item)) {
    context.addIssue({
      code: 'custom',
      path: ['locations'],
      message: 'starts at a location other than the primary one',
    });
  }
});

/** One flow that a lens could not trace to its end, numbered across every report. */
export const UntracedFlowSchema = z.strictObject({
  id: z.string().regex(/^U\d{2,}$/),
  report: z.string().min(1),
  file: z.string().min(1),
  line: z.number().int().positive().nullable(),
  description: z.string().min(1),
  items: z.array(z.string().min(1)),
  closableByRead: z.boolean(),
  closure: z
    .strictObject({ report: z.string().min(1), outcome: z.string().min(1) })
    .optional()
    .describe('A closing read that did not close the flow, with what it found; absent when none was attempted.'),
});

/** The file that the match agent writes, which links merged items to earlier findings and carries the rest. */
export const MatchFileSchema = z.strictObject({
  links: z.array(
    z.strictObject({
      item: z.string().regex(/^M\d{2,}$/),
      finding: z.string().regex(/^M\d{2,}$/),
      reason: z.string().trim().min(1),
    }),
  ),
  carried: z.array(
    z
      .strictObject({
        finding: z.string().regex(/^M\d{2,}$/),
        label: z.string().min(1),
        lens: z.string().min(1),
        entry: z.string().min(1),
        file: z.string().min(1),
        startLine: z.number().int().positive(),
        endLine: z.number().int().positive().nullable(),
        locations: z
          .array(PositionSchema)
          .min(1)
          .optional()
          .describe('Every location of the flaw in the current code, the primary location first.'),
        flaw: z.string().min(1),
        attackPath: z.string().min(1),
        fix: z.string().min(1),
        likelihood: ScoreSchema,
        impact: ScoreSchema,
        condition: z.string().min(1).nullable(),
        reason: z.string().trim().min(1),
      })
      .refine(({ startLine, endLine }) => endLine === null || endLine >= startLine, {
        path: ['endLine'],
        error: 'is below startLine',
      })
      .refine((entry) => entry.locations === undefined || startsAtPrimary(entry.locations, entry), {
        path: ['locations'],
        error: 'starts at a location other than the primary one',
      }),
  ),
  outside: z.array(z.strictObject({ finding: z.string().regex(/^M\d{2,}$/), reason: z.string().trim().min(1) })),
});

/** One finding that the reviewer adds at stage 5: the fields of a carried finding, with how it was found. */
const AddedFindingSchema = z
  .strictObject({
    label: z.string().min(1),
    lens: z
      .string()
      .min(1)
      .describe("The lens file, relative to the brief's directory, whose entry the flaw falls under."),
    entry: z.string().min(1),
    file: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive().nullable(),
    locations: z
      .array(PositionSchema)
      .min(1)
      .optional()
      .describe('Every location of the flaw, the primary location first.'),
    flaw: z.string().min(1),
    attackPath: z.string().min(1),
    fix: z.string().min(1),
    likelihood: ScoreSchema,
    impact: ScoreSchema,
    condition: z.string().min(1).nullable(),
    reason: z.string().trim().min(1).describe('How the reviewer found the flaw.'),
  })
  .refine(({ startLine, endLine }) => endLine === null || endLine >= startLine, {
    path: ['endLine'],
    error: 'is below startLine',
  })
  .refine((entry) => entry.locations === undefined || startsAtPrimary(entry.locations, entry), {
    path: ['locations'],
    error: 'starts at a location other than the primary one',
  });

/** One limit of the review that the reviewer records at stage 5, with an optional question for the client. */
const AddedLimitSchema = z.strictObject({
  subject: z.string().trim().min(1).describe('What the review could not check.'),
  reason: z.string().trim().min(1).describe('Why the review could not check it.'),
  row: z.string().min(1).optional().describe('The queue row whose reading raised the limit.'),
  question: z.string().trim().min(1).optional().describe('The question for the client that would settle the limit.'),
});

/**
 * The file that the reviewer writes for `add --file`: the findings and the limits of one round, with the reviewer who
 * raised them. A round has at least one of either.
 */
export const AdditionsFileSchema = z
  .strictObject({
    reviewer: z.string().trim().min(1).describe('The name of the reviewer who raised the findings and the limits.'),
    findings: z.array(AddedFindingSchema).optional(),
    limits: z.array(AddedLimitSchema).optional(),
  })
  .refine(({ findings = [], limits = [] }) => findings.length > 0 || limits.length > 0, {
    path: ['findings'],
    error: 'a round needs at least one entry in findings or limits',
  });

/** A limit that `add` recorded, with its ID, the reviewer who raised it, and its round. */
export const RecordedLimitSchema = AddedLimitSchema.extend({
  id: z.string().regex(/^L\d{2,}$/, 'expected L followed by two or more digits'),
  reviewer: z.string().trim().min(1),
  round: z.number().int().positive(),
});

/**
 * The file that `add` writes, `added.json` in the run directory: every item and every limit that the reviewer added,
 * in order.
 */
export const AddedFileSchema = z.strictObject({
  items: z.array(MergedItemSchema),
  limits: z.array(RecordedLimitSchema).default([]),
});

/**
 * The run record's additions section: the added items' file, and each round's input, refuter input, and refutation; a
 * round without findings has neither of the last two.
 */
export const AdditionsRecordSchema = z.strictObject({
  output: z.string().min(1),
  rounds: z.array(
    z.strictObject({
      round: z.number().int().positive(),
      input: z.string().min(1),
      refuterInput: z.string().min(1).nullable(),
      refutation: z.string().min(1).nullable(),
      counts: z.strictObject({ findings: CountSchema, limits: CountSchema.default(0) }),
    }),
  ),
});

/** The file that `merge` writes, `merged.json` in the run directory. */
export const MergedFileSchema = z.strictObject({
  items: z.array(MergedItemSchema),
  untraced: z.array(UntracedFlowSchema),
  decisions: MergeDecisionsSchema,
});

/** The run record's merge section. */
export const MergeRecordSchema = z.strictObject({
  output: z.string().min(1),
  counts: z.strictObject({ items: CountSchema, untracedFlows: CountSchema, closedFlows: CountSchema.optional() }),
  decisions: MergeDecisionsSchema,
});

/** The run record's match section: the match file that `match` recorded, with its counts. */
export const MatchRecordSchema = z.strictObject({
  output: z.string().min(1),
  counts: z.strictObject({ links: CountSchema, carried: CountSchema, outside: CountSchema }),
});

export type AddedFile = z.infer<typeof AddedFileSchema>;

export type AdditionsFile = z.infer<typeof AdditionsFileSchema>;

export type AdditionsRecord = z.infer<typeof AdditionsRecordSchema>;

export type MatchFile = z.infer<typeof MatchFileSchema>;

export type MatchRecord = z.infer<typeof MatchRecordSchema>;

export type MergedFile = z.infer<typeof MergedFileSchema>;

export type MergedItem = z.infer<typeof MergedItemSchema>;

export type MergeRecord = z.infer<typeof MergeRecordSchema>;

export type RecordedLimit = z.infer<typeof RecordedLimitSchema>;

export type UntracedFlow = z.infer<typeof UntracedFlowSchema>;

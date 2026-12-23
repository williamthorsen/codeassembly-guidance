/**
 * The run record, `run.json`, with the stage inputs and the sections that the stages from the queue on record in it.
 */
import { z } from 'zod';

import { AdditionsRecordSchema, MatchRecordSchema, MergedItemSchema, MergeRecordSchema } from './merge-schemas.ts';
import { QUEUE_DISPOSITIONS, QueueEntrySchema, RowIdSchema } from './queue-input-schemas.ts';
import { FindingRefutationSchema, QUEUE_ROW_TYPES, ScoredSeveritySchema } from './queue-schemas.ts';
import {
  BatchCountSchema,
  BriefVersionSchema,
  CountSchema,
  CoverageRecordSchema,
  ExportRecordSchema,
  PURPOSES,
  ReadingDepthRecordSchema,
  STAGE_NUMBERS,
  ToolRecordSchema,
} from './schemas.ts';

/**
 * One challenger's input, `challenges/batch-{nn}.json` in the run directory: each finding row of its batch with the
 * finding, the refutation, and the run's recommendation.
 */
export const ChallengeInputSchema = z.strictObject({
  rows: z.array(
    z.strictObject({
      row: RowIdSchema,
      item: MergedItemSchema,
      refutation: FindingRefutationSchema,
      recommendation: QueueEntrySchema.omit({ row: true }),
    }),
  ),
});

/** The input and output file of one agent of a batched stage 5 step. */
const BatchFilesShape = { input: z.string().min(1), output: z.string().min(1) };

/** The run record's challenge section: each challenger's input and output file, with the count of its rows. */
export const ChallengeInputRecordSchema = z.strictObject({
  batches: z.array(z.strictObject({ ...BatchFilesShape, counts: z.strictObject({ rows: BatchCountSchema }) })),
});

/** The run record's reading-guide section: each agent's input and output file, with the count of its files. */
export const ReadingGuideInputRecordSchema = z.strictObject({
  batches: z.array(z.strictObject({ ...BatchFilesShape, counts: z.strictObject({ files: BatchCountSchema }) })),
});

/** A closure group's input, `trace/{lens slug}-{nn}.json`: the originating lens and the flows that its read closes. */
export const TraceInputSchema = z.strictObject({
  lens: z.strictObject({
    path: z.string().min(1),
    standard: z.string().min(1),
    edition: z.string().min(1),
    label: z.string().min(1),
  }),
  categories: z.array(z.string().min(1)).nullable(),
  passing: z.array(z.string().min(1)),
  flows: z.array(
    z.strictObject({
      flow: z.string().min(1).describe('The flow reference that a closure names: `{report name}#{n}`.'),
      file: z.string().min(1),
      line: z.number().int().positive().nullable(),
      description: z.string().min(1),
      findings: z.array(z.string().min(1)).describe('Each dependent finding: `{report name}/{finding ID}`.'),
      closingFiles: z.array(z.string().min(1)).min(1),
    }),
  ),
});

/** The run record's trace-closure section: each group's input, batch, and closing report, and the ungrouped flows. */
export const TraceInputRecordSchema = z.strictObject({
  groups: z.array(
    z.strictObject({
      name: z.string().min(1),
      ...BatchFilesShape,
      batch: z.string().min(1),
      flows: z.array(z.string().min(1)).min(1),
      counts: z.strictObject({ files: BatchCountSchema }),
    }),
  ),
  ungrouped: z.array(z.string().min(1)),
});

/** The run record's queue section. */
export const QueueRecordSchema = z.strictObject({
  output: z.string().min(1),
  markdown: z.string().min(1),
  html: z.string().min(1).optional().describe('The reviewer page; absent from a run record of an earlier helper.'),
  sensitive: z.array(z.string().min(1)),
  unreadReasons: z.record(z.string().min(1), z.string().min(1)),
  recommendations: z.string().min(1).nullable(),
  counts: z.strictObject({
    rowsByType: z
      .partialRecord(z.enum(QUEUE_ROW_TYPES), CountSchema)
      .describe('The rows of each type; a record of an earlier helper lacks the types that it did not queue.'),
  }),
});

/** A reviewer's disposition of one queue row, as `report` resolves and records it. */
export const ResolvedDispositionSchema = z.strictObject({
  row: RowIdSchema,
  type: z.enum(QUEUE_ROW_TYPES),
  disposition: z.enum(QUEUE_DISPOSITIONS),
  severity: ScoredSeveritySchema.nullable(),
  into: z
    .array(RowIdSchema)
    .min(1)
    .optional()
    .describe('The finding rows that absorb a `consolidated` row; absent otherwise.'),
  reason: z.string().min(1),
  reviewer: z.string().min(1),
  acceptedRecommendation: z.boolean().nullable(),
});

/** Which files of one sensitive-code row the reviewer read, as `report` resolves and records it. */
export const AttestationSchema = z.strictObject({
  row: RowIdSchema,
  files: z.array(z.string().min(1)).min(1),
  filesRead: z.array(z.string().min(1)),
  reviewer: z.string().min(1),
});

/** The run record's report section. */
export const ReportRecordSchema = z.strictObject({
  output: z.string().min(1),
  template: z
    .string()
    .min(1)
    .optional()
    .describe('The template that rendered the report; absent from an earlier run record.'),
  notes: z.string().min(1).optional().describe('The report notes; absent from an earlier run record.'),
  sarif: z
    .string()
    .min(1)
    .optional()
    .describe("The SARIF log of the report's final findings; absent from an earlier run record."),
  deliverable: z
    .strictObject({
      html: z.string().min(1),
      pdf: z.string().min(1).optional().describe('The PDF; absent when no browser printed one.'),
    })
    .optional()
    .describe('The deliverable; absent from an earlier run record and from a run whose notes lack `document`.'),
  dispositions: z.array(ResolvedDispositionSchema),
  attestations: z
    .array(AttestationSchema)
    .optional()
    .describe('Each sensitive-code row with the files that the reviewer read; absent from an earlier run record.'),
});

export const StageTimesSchema = z.strictObject({
  start: z.string().optional(),
  end: z.string().optional(),
});

/**
 * The run record. It is loose so that a command that rewrites it keeps the sections written by commands that this
 * schema does not describe. Every count in a section is a field of the section's `counts` object, named for what it
 * counts.
 */
export const RunRecordSchema = z.looseObject({
  briefVersion: BriefVersionSchema,
  /** The absolute path of the brief that `init-run` recorded; absent from a record written before it did. */
  brief: z.string().min(1).optional(),
  stages: z.partialRecord(z.enum(STAGE_NUMBERS), StageTimesSchema),
  export: ExportRecordSchema.optional(),
  purpose: z.enum(PURPOSES).optional(),
  revealFlagged: z.boolean().optional(),
  baseline: z.strictObject({ tools: z.array(ToolRecordSchema) }).optional(),
  readingDepth: ReadingDepthRecordSchema.optional(),
  coverage: CoverageRecordSchema.optional(),
  traceInput: TraceInputRecordSchema.optional(),
  merge: MergeRecordSchema.optional(),
  matchInput: z.strictObject({ output: z.string().min(1) }).optional(),
  match: MatchRecordSchema.optional(),
  refuterInput: z.strictObject({ output: z.string().min(1) }).optional(),
  challengeInput: ChallengeInputRecordSchema.optional(),
  readingGuideInput: ReadingGuideInputRecordSchema.optional(),
  queue: QueueRecordSchema.optional(),
  additions: AdditionsRecordSchema.optional(),
  report: ReportRecordSchema.optional(),
});

export type Attestation = z.infer<typeof AttestationSchema>;

export type ChallengeInput = z.infer<typeof ChallengeInputSchema>;

export type ChallengeInputRecord = z.infer<typeof ChallengeInputRecordSchema>;

export type QueueRecord = z.infer<typeof QueueRecordSchema>;

export type ReportRecord = z.infer<typeof ReportRecordSchema>;

export type ResolvedDisposition = z.infer<typeof ResolvedDispositionSchema>;

export type RunRecord = z.infer<typeof RunRecordSchema>;

export type StageTimes = z.infer<typeof StageTimesSchema>;

export type TraceInput = z.infer<typeof TraceInputSchema>;

export type TraceInputRecord = z.infer<typeof TraceInputRecordSchema>;

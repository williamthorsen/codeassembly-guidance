/**
 * The brief versions, the shared counts, and the run record's earliest sections: the export, the baseline's scanner
 * results, the reading depth, and coverage.
 */
import { z } from 'zod';

/** The version of the security-review brief that the helper implements, which a new run records. */
export const BRIEF_VERSION = 29;

/** The first brief version whose runs record their manifest and observations in `records.jsonl`. */
export const RECORDS_BRIEF_VERSION = 15;

/** The first brief version whose runs need the reviewer's client-facing text for each reported finding. */
export const FINDING_TEXT_BRIEF_VERSION = 24;

/** The first brief version whose runs let the reviewer add a finding to the queue at stage 5. */
export const ADDITIONS_BRIEF_VERSION = 25;

/** The first brief version whose runs let the reviewer record a limit of the review, or a question for the client. */
export const LIMITS_BRIEF_VERSION = 26;

/**
 * The first brief version whose runs need a weakness in every finding text, themes in the report notes, and the
 * client-facing fields of every limit.
 */
export const CLIENT_RECORDS_BRIEF_VERSION = 27;

/**
 * The first brief version whose runs need the report notes' `document`, from which the deliverable's cover is built.
 */
export const DELIVERABLE_BRIEF_VERSION = 28;

/** The brief versions whose runs the helper still reads, so that a run begun under an earlier one can resume. */
export const BriefVersionSchema = z.union([
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
  z.literal(8),
  z.literal(9),
  z.literal(10),
  z.literal(11),
  z.literal(12),
  z.literal(13),
  z.literal(14),
  z.literal(15),
  z.literal(16),
  z.literal(17),
  z.literal(18),
  z.literal(19),
  z.literal(20),
  z.literal(21),
  z.literal(23),
  z.literal(24),
  z.literal(25),
  z.literal(26),
  z.literal(27),
  z.literal(28),
  z.literal(BRIEF_VERSION),
]);

/** A number of things, the value of each field of a section's `counts`. */
export const CountSchema = z.number().int().nonnegative();

/** The number of things in one batch, which is never empty. */
export const BatchCountSchema = z.number().int().positive();

export const STAGE_NUMBERS = ['0', '1', '2', '3', '4', '5', '6'] as const;

export const ExportRecordSchema = z.strictObject({
  commit: z.string().regex(/^[0-9a-f]{40,64}$/),
  root: z.string().min(1),
  repository: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The basename of the root's main worktree, or of the root outside a linked worktree; absent from an earlier export.",
    ),
  scope: z.array(z.string().min(1)).min(1),
  exclude: z.array(z.string().min(1)),
  out: z.string().min(1),
  files: z.array(z.string().min(1)),
});

export const PURPOSES = ['review', 'rehearsal'] as const;

/** The reading depths: `full` reads every counted file, and `risk-based` is the reviewer's decision to read fewer. */
export const READING_DEPTHS = ['full', 'risk-based'] as const;

export const COVERAGE_EXCLUSIONS = ['link', 'lockfile', 'binary'] as const;

export const DISPOSITIONS = ['lead', 'out-of-scope', 'dismissed'] as const;

export const TOOL_STATUSES = ['ran', 'not-run', 'failed'] as const;

/** One saved scanner result, projected from the tool's report through an allowlist of fields. */
export const ScanResultSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z-]*-\d{2,}$/),
  tool: z.string().min(1),
  rule: z.string().min(1),
  file: z.string().min(1).nullable(),
  startLine: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  commit: z.string().min(1).nullable(),
  reference: z.string().min(1).nullable(),
  severity: z.string().min(1).nullable(),
  detail: z.string().min(1).nullable(),
  disposition: z.enum(DISPOSITIONS),
  reason: z.string().min(1).nullable(),
});

/** The file in which one tool's results are saved, `baseline/{tool}.json` in the run directory. */
export const ResultsFileSchema = z.strictObject({
  tool: z.string().min(1),
  results: z.array(ScanResultSchema),
});

/** One row of the run record's baseline table. */
export const ToolRecordSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().min(1).nullable(),
  route: z.string().min(1).nullable(),
  commands: z.array(z.string().min(1)),
  status: z.enum(TOOL_STATUSES),
  reason: z.string().min(1).nullable(),
  detail: z.string().min(1).nullable(),
  counts: z.strictObject({ results: CountSchema, visible: CountSchema.optional() }),
  output: z.string().min(1).nullable(),
});

/** The run record's reading-depth section: the reviewer's decision, with its reason. Absent means `full`. */
export const ReadingDepthRecordSchema = z.strictObject({
  depth: z.enum(READING_DEPTHS),
  reason: z.string().min(1),
  reviewer: z.string().min(1),
});

/** The run record's coverage section: the last coverage computed over the lens reports. */
export const CoverageRecordSchema = z.strictObject({
  reports: z.array(z.string().min(1)),
  counts: z.strictObject({ readableFiles: CountSchema, filesRead: CountSchema }),
  complete: z.boolean(),
  groups: z.array(z.strictObject({ directory: z.string().min(1), files: z.array(z.string().min(1)) })),
  excluded: z.array(z.strictObject({ file: z.string().min(1), reason: z.enum(COVERAGE_EXCLUSIONS) })),
});

export type CoverageExclusion = (typeof COVERAGE_EXCLUSIONS)[number];
export type CoverageRecord = z.infer<typeof CoverageRecordSchema>;
export type Disposition = (typeof DISPOSITIONS)[number];

export type ExportRecord = z.infer<typeof ExportRecordSchema>;

export type Purpose = (typeof PURPOSES)[number];

export type ReadingDepth = (typeof READING_DEPTHS)[number];
export type ReadingDepthRecord = z.infer<typeof ReadingDepthRecordSchema>;

export type ResultsFile = z.infer<typeof ResultsFileSchema>;

export type ScanResult = z.infer<typeof ScanResultSchema>;

export type StageNumber = (typeof STAGE_NUMBERS)[number];

export type ToolRecord = z.infer<typeof ToolRecordSchema>;
export type ToolStatus = (typeof TOOL_STATUSES)[number];

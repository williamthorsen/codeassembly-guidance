/** The documents that the security-review helper reads and writes: the run record and its sections. */
import { z } from 'zod';

import {
  ChallengeItemSchema,
  CONFIDENCES,
  FOLLOW_UP_OUTCOMES,
  GuideSchema,
  LocationsSchema,
  PositionSchema,
  QUEUE_DISPOSITIONS,
  QueueEntrySchema,
  RowIdSchema,
  ScoreSchema,
  SEVERITIES,
  startsAtPrimary,
} from './input-schemas.ts';
import { FindingIdSchema, ObservationEvidenceSchema, ObservationIdSchema } from './records-schemas.ts';

/** The version of the security-review brief that the helper implements, which a new run records. */
export const BRIEF_VERSION = 24;

/** The first brief version whose runs record their manifest and observations in `records.jsonl`. */
export const RECORDS_BRIEF_VERSION = 15;

/** The first brief version whose runs need the reviewer's client-facing text for each reported finding. */
export const FINDING_TEXT_BRIEF_VERSION = 24;

/** The brief versions whose runs the helper still reads, so that a run begun under an earlier one can resume. */
const BriefVersionSchema = z.union([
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
  z.literal(BRIEF_VERSION),
]);

/** A number of things, the value of each field of a section's `counts`. */
const CountSchema = z.number().int().nonnegative();

/** The number of things in one batch, which is never empty. */
const BatchCountSchema = z.number().int().positive();

export const STAGE_NUMBERS = ['0', '1', '2', '3', '4', '5', '6'] as const;

export const ExportRecordSchema = z.strictObject({
  commit: z.string().regex(/^[0-9a-f]{40,64}$/),
  root: z.string().min(1),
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

const MergeDecisionsSchema = z.strictObject({
  join: z.array(z.array(z.string().min(1))),
  keepApart: z.array(z.array(z.string().min(1))),
});

/**
 * One item of `merged.json`: the findings, from any lens or batch, that report one flaw at one location or several, or
 * the observation that `match` carries from an earlier finding that no lens reported.
 */
export const MergedItemObjectSchema = z.strictObject({
  id: z.string().regex(/^M\d{2,}$/),
  label: z.string().min(1),
  labels: z.array(z.string().min(1)),
  sources: z.array(z.string().min(1)).describe('Each lens finding of the item; empty for a carried item.'),
  severities: z.array(
    z.strictObject({
      likelihood: ScoreSchema,
      impact: ScoreSchema,
      severity: z.enum(SEVERITIES),
      condition: z.string().min(1).nullable(),
      sources: z.array(z.string().min(1)).describe('The lens findings that score the item so; empty when carried.'),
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
});

export const MergedItemSchema = MergedItemObjectSchema.superRefine((item, context) => {
  const hasSources = item.sources.length > 0 && item.severities.every(({ sources }) => sources.length > 0);
  if ((item.carried === undefined) !== hasSources) {
    context.addIssue({ code: 'custom', path: ['sources'], message: 'only a carried item has no sources' });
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
        message: 'is below startLine',
      })
      .refine((entry) => entry.locations === undefined || startsAtPrimary(entry.locations, entry), {
        path: ['locations'],
        error: 'starts at a location other than the primary one',
      }),
  ),
  outside: z.array(z.strictObject({ finding: z.string().regex(/^M\d{2,}$/), reason: z.string().trim().min(1) })),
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

export const QUEUE_ROW_TYPES = [
  'finding',
  'follow-up',
  'dismissed-lead',
  'untraced-flow',
  'sensitive-code',
  'coverage',
] as const;

/** How a follow-up row's earlier finding reaches this run: linked or carried into a finding row, or outside the export. */
export const FOLLOW_UP_LINK_KINDS = ['link', 'carried', 'outside-export'] as const;

/** A severity on the brief's scale, with the condition on which it depends. */
export const ScoredSeveritySchema = z.strictObject({
  likelihood: ScoreSchema,
  impact: ScoreSchema,
  severity: z.enum(SEVERITIES),
  condition: z.string().min(1).nullable(),
});

const RecommendationSchema = QueueEntrySchema.omit({ row: true }).nullable();

/** The refuter's verdict on a finding row, with the severity that the refuter would assign. */
const FindingRefutationSchema = z.strictObject({
  verdict: z.enum(['upheld', 'disputed']),
  argument: z.string().min(1),
  fromMemory: z.boolean(),
  severity: ScoredSeveritySchema,
});

/**
 * Why a finding needs the reviewer's ruling: a lens or a `changed` recommendation scores it high or critical, it has
 * no recommendation, or its challenger disagrees with the recommendation.
 */
export const RULING_REASONS = ['severity', 'no-recommendation', 'challenged'] as const;

/** One row of the review queue, by the trigger that put it there. */
export const QueueRowSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('finding'),
    id: RowIdSchema,
    item: MergedItemSchema,
    refutation: FindingRefutationSchema,
    recommendation: RecommendationSchema,
    challenge: ChallengeItemSchema.omit({ row: true })
      .nullable()
      .optional()
      .describe(
        "The challenger's verdict on the recommendation; null before the challenge step, absent from an earlier queue.",
      ),
    ruling: z
      .strictObject({ needed: z.boolean(), reasons: z.array(z.enum(RULING_REASONS)) })
      .optional()
      .describe('Whether the finding needs a ruling and why; absent from an earlier queue.'),
    earlier: z
      .array(
        z.strictObject({
          finding: z.string().regex(/^M\d{2,}$/),
          kind: z.enum(['link', 'carried']),
          status: z.enum(FOLLOW_UP_OUTCOMES).describe("The finding's status before this run."),
        }),
      )
      .describe('Each earlier finding that `match` linked to the item or carried into it; empty when there is none.'),
  }),
  z.strictObject({
    type: z.literal('follow-up'),
    id: FindingIdSchema.describe("The earlier finding's ID."),
    status: z.enum(FOLLOW_UP_OUTCOMES).describe("The finding's status before this run."),
    severity: ScoredSeveritySchema.nullable().describe("The finding's severity before this run."),
    originCommit: z.string().min(1).describe('The commit of the run that minted the finding.'),
    evidence: ObservationEvidenceSchema.describe("The finding's evidence, from the seal that minted it."),
    required: z
      .boolean()
      .describe('Whether the seal needs a follow-up: true for an unresolved finding, false for a linked resolved one.'),
    link: z
      .strictObject({
        kind: z.enum(FOLLOW_UP_LINK_KINDS),
        row: RowIdSchema.nullable().describe(
          'The finding row whose observation reports the flaw; null outside the export.',
        ),
        reason: z.string().min(1).nullable().describe("The match's reason; null for a carried observation."),
        decision: z
          .enum(['confirmed', 'rejected'])
          .nullable()
          .describe("The linked observation's ruling, or before one its recommendation; null without either."),
        source: z.enum(['ruling', 'recommendation']).nullable().describe('Where `decision` comes from.'),
      })
      .nullable()
      .describe('How `match` recorded the finding in this run; null when it did not.'),
    allowed: z
      .array(
        z.strictObject({
          outcome: z.enum(FOLLOW_UP_OUTCOMES),
          condition: z
            .string()
            .min(1)
            .nullable()
            .describe(
              'When the outcome applies, as a clause such as `when M06 is confirmed`; null when it always does.',
            ),
        }),
      )
      .describe('The outcomes that the evidence allows.'),
    prefill: z
      .strictObject({ outcome: z.enum(FOLLOW_UP_OUTCOMES), reason: z.string().min(1) })
      .nullable()
      .describe('The outcome that "as recommended" accepts, or null when only the reviewer can tell.'),
    followUp: z
      .strictObject({
        outcome: z.enum(FOLLOW_UP_OUTCOMES),
        observation: ObservationIdSchema.nullable(),
        duplicateOf: FindingIdSchema.nullable(),
        reason: z.string().min(1),
        reviewer: z.string().min(1),
      })
      .nullable()
      .describe("The follow-up in force in this run's records, or null."),
    recommendation: z.null(),
  }),
  z.strictObject({
    type: z.literal('dismissed-lead'),
    id: RowIdSchema,
    tool: z.string().min(1),
    rule: z.string().min(1),
    reference: z.string().min(1).nullable(),
    file: z.string().min(1).nullable(),
    startLine: z.number().int().positive().nullable(),
    reason: z.string().min(1),
    recommendation: RecommendationSchema,
  }),
  z.strictObject({
    type: z.literal('untraced-flow'),
    id: RowIdSchema,
    flow: UntracedFlowSchema,
    recommendation: RecommendationSchema,
  }),
  z.strictObject({
    type: z.literal('sensitive-code'),
    id: RowIdSchema,
    path: z.string().min(1),
    files: z.array(z.string().min(1)).min(1),
    items: z.array(z.string().min(1)),
    reports: z.array(z.string().min(1)),
    byFile: z
      .array(
        z.strictObject({
          file: z.string().min(1),
          items: z.array(z.string().min(1)),
          reports: z.array(z.string().min(1)),
          readers: z
            .array(z.strictObject({ label: z.string().min(1), batch: z.number().int().positive().nullable() }))
            .optional()
            .describe(
              "Each lens report that read the file, by its lens's label and its batch; absent from an earlier queue.",
            ),
          guide: GuideSchema.nullable()
            .optional()
            .describe('The reading guide; null before the reading-guide step, absent from an earlier queue.'),
        }),
      )
      .optional()
      .describe(
        'Each file with the items located in it and the lens reports that read it; absent from an earlier queue.',
      ),
    reading: z.string().min(1).nullable().optional().describe("The run's reading note; absent from an earlier queue."),
    recommendation: RecommendationSchema,
  }),
  z.strictObject({
    type: z.literal('coverage'),
    id: RowIdSchema,
    directory: z.string().min(1),
    files: z.array(z.string().min(1)).min(1),
    reason: z.string().min(1),
    recommendation: RecommendationSchema,
  }),
]);

/** The file that `queue` writes, `queue.json` in the run directory. */
export const QueueFileSchema = z.strictObject({
  commit: z.string().min(1),
  briefVersion: BriefVersionSchema,
  purpose: z.enum(PURPOSES),
  readingDepth: ReadingDepthRecordSchema.omit({ reviewer: true }).optional(),
  rows: z.array(QueueRowSchema),
  gaps: z
    .strictObject({
      unruled: z.array(ObservationIdSchema),
      contradicting: z.array(FindingIdSchema),
      missing: z.array(FindingIdSchema),
      untexted: z
        .array(ObservationIdSchema)
        .optional()
        .describe('The reported observations without an approved finding text; absent from an earlier queue.'),
    })
    .nullable()
    .optional()
    .describe(
      'What the run lacks before its seal, once its records contain a ruling or a follow-up; null before, absent from an earlier queue.',
    ),
});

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
  report: ReportRecordSchema.optional(),
});

export type Attestation = z.infer<typeof AttestationSchema>;
export type ChallengeInput = z.infer<typeof ChallengeInputSchema>;
export type ChallengeInputRecord = z.infer<typeof ChallengeInputRecordSchema>;
export type CoverageExclusion = (typeof COVERAGE_EXCLUSIONS)[number];
export type CoverageRecord = z.infer<typeof CoverageRecordSchema>;
export type Disposition = (typeof DISPOSITIONS)[number];
export type FollowUpLinkKind = (typeof FOLLOW_UP_LINK_KINDS)[number];
export type FollowUpRow = Extract<QueueRow, { type: 'follow-up' }>;
export type ExportRecord = z.infer<typeof ExportRecordSchema>;
export type MatchFile = z.infer<typeof MatchFileSchema>;
export type MatchRecord = z.infer<typeof MatchRecordSchema>;
export type MergedFile = z.infer<typeof MergedFileSchema>;
export type MergedItem = z.infer<typeof MergedItemSchema>;
export type MergeRecord = z.infer<typeof MergeRecordSchema>;
export type Purpose = (typeof PURPOSES)[number];
export type QueueFile = z.infer<typeof QueueFileSchema>;
export type QueueRecord = z.infer<typeof QueueRecordSchema>;
export type QueueRow = z.infer<typeof QueueRowSchema>;
export type QueueRowType = (typeof QUEUE_ROW_TYPES)[number];
export type ReadingDepth = (typeof READING_DEPTHS)[number];
export type ReadingDepthRecord = z.infer<typeof ReadingDepthRecordSchema>;
export type ReportRecord = z.infer<typeof ReportRecordSchema>;
export type ResolvedDisposition = z.infer<typeof ResolvedDispositionSchema>;
export type ResultsFile = z.infer<typeof ResultsFileSchema>;
export type RulingReason = (typeof RULING_REASONS)[number];
export type RunRecord = z.infer<typeof RunRecordSchema>;
export type ScanResult = z.infer<typeof ScanResultSchema>;
export type ScoredSeverity = z.infer<typeof ScoredSeveritySchema>;
export type StageNumber = (typeof STAGE_NUMBERS)[number];
export type StageTimes = z.infer<typeof StageTimesSchema>;
export type ToolRecord = z.infer<typeof ToolRecordSchema>;
export type ToolStatus = (typeof TOOL_STATUSES)[number];
export type TraceInput = z.infer<typeof TraceInputSchema>;
export type TraceInputRecord = z.infer<typeof TraceInputRecordSchema>;
export type UntracedFlow = z.infer<typeof UntracedFlowSchema>;

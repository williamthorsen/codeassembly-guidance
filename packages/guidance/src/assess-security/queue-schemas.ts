/** The review queue, `queue.json`: its rows, by the trigger that put each one there, and the file that holds them. */
import { z } from 'zod';

import { ScoreSchema, SEVERITIES } from './input-schemas.ts';
import { MergedItemSchema, RecordedLimitSchema, UntracedFlowSchema } from './merge-schemas.ts';
import { ObservationEvidenceSchema } from './observation-evidence.ts';
import { ChallengeItemSchema, GuideSchema, QueueEntrySchema, RowIdSchema } from './queue-input-schemas.ts';
import { FindingIdSchema, ObservationIdSchema } from './record-ids.ts';
import { FOLLOW_UP_OUTCOMES } from './report-input-schemas.ts';
import { BriefVersionSchema, PURPOSES, ReadingDepthRecordSchema } from './schemas.ts';

export const QUEUE_ROW_TYPES = [
  'finding',
  'follow-up',
  'dismissed-lead',
  'untraced-flow',
  'sensitive-code',
  'coverage',
] as const;

/**
 * How a follow-up row's earlier finding reaches this run: linked or carried into a finding row, or outside the
 * export.
 */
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
export const FindingRefutationSchema = z.strictObject({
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

/** One category that a merged item's label names, with the details that its lens file states. */
export const QueueCategorySchema = z.strictObject({
  label: z.string().min(1).describe("The finding label that names the category: the lens's label and the entry ID."),
  entry: z.string().min(1).describe('The entry ID within the lens, such as `A03`.'),
  name: z.string().min(1).describe("The entry's name, from its heading."),
  lookFor: z.string().min(1).describe("The entry's `**Look for:**` text."),
  cwes: z.array(z.number().int().positive()).describe("The CWE numbers of the entry's `**CWEs:**` line."),
  sources: z.array(z.string().min(1)).min(1).describe("The lens frontmatter's `source` URLs."),
  entrySource: z.string().min(1).nullable().describe("The entry's `**Source:**` line, or null without one."),
});

/** The file that `queue` writes, `queue.json` in the run directory. */
export const QueueFileSchema = z.strictObject({
  commit: z.string().min(1),
  briefVersion: BriefVersionSchema,
  purpose: z.enum(PURPOSES),
  readingDepth: ReadingDepthRecordSchema.omit({ reviewer: true }).optional(),
  repository: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The reviewed repository's name: the export's `repository`, or the basename of an earlier export's root; absent from an earlier queue.",
    ),
  scope: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe("The export's scope paths, which the review covered; absent from an earlier queue."),
  categories: z
    .array(QueueCategorySchema)
    .optional()
    .describe(
      "Each category that a merged item's label or labels name, sorted by label, read from the lens files that the lens reports name; absent from an earlier queue.",
    ),
  rows: z.array(QueueRowSchema),
  limits: z
    .array(RecordedLimitSchema)
    .optional()
    .describe('Each limit of the review that the reviewer recorded through `add`; absent when the run has none.'),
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

export type FindingRow = Extract<QueueRow, { type: 'finding' }>;

export type FollowUpLinkKind = (typeof FOLLOW_UP_LINK_KINDS)[number];

export type FollowUpRow = Extract<QueueRow, { type: 'follow-up' }>;

export type QueueCategory = z.infer<typeof QueueCategorySchema>;

export type QueueFile = z.infer<typeof QueueFileSchema>;

export type QueueRow = z.infer<typeof QueueRowSchema>;

export type QueueRowType = (typeof QUEUE_ROW_TYPES)[number];

export type RulingReason = (typeof RULING_REASONS)[number];

export type ScoredSeverity = z.infer<typeof ScoredSeveritySchema>;

export type SensitiveRow = Extract<QueueRow, { type: 'sensitive-code' }>;

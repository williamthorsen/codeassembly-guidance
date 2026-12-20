/**
 * The files that the stage 5 agents write for the review queue: the recommendations, the challenges, and the reading
 * guides.
 */
import { z } from 'zod';

import { ScoreSchema } from './input-schemas.ts';

export const QUEUE_DISPOSITIONS = ['confirmed', 'rejected', 'changed', 'consolidated'] as const;

/** A queue row's ID: a merged item, an untraced flow, sensitive code, a coverage group, or a saved scanner result. */
export const RowIdSchema = z
  .string()
  .regex(/^(?:[MUCG]\d{2,}|[a-z][a-z-]*-\d{2,})$/)
  .describe('The ID of a row of queue.json.');

/** The ID of a finding row, the only row type whose IDs start with `M`. */
export const FINDING_ROW_ID = /^M\d{2,}$/;

/** The finding rows that absorb a consolidated finding. */
const IntoSchema = z
  .array(RowIdSchema.regex(FINDING_ROW_ID, 'a consolidation names finding rows'))
  .min(1)
  .optional()
  .describe('Required by `consolidated` alone: each finding row that absorbs this finding.');

/**
 * One entry of the recommendations or the dispositions: a row's disposition, its reason, a changed severity, and the
 * findings that absorb a consolidated one.
 */
export const QueueEntrySchema = z.strictObject({
  row: RowIdSchema,
  disposition: z
    .enum(QUEUE_DISPOSITIONS)
    .describe(
      '`changed` and `consolidated` apply to a finding row only: `changed` changes its severity to likelihood × impact, and `consolidated` joins it to the findings that `into` names.',
    ),
  likelihood: ScoreSchema.optional(),
  impact: ScoreSchema.optional(),
  condition: z.string().min(1).nullable().optional(),
  into: IntoSchema,
  reason: z.string().trim().min(1),
});

/** The ID of a sensitive-code row, the only row type whose IDs start with `C`. */
export const SENSITIVE_ROW_ID = /^C\d{2,}$/;

/** The run's note on a sensitive-code row: what the lenses found in its files. */
export const ReadingNoteSchema = z.strictObject({
  row: RowIdSchema.regex(SENSITIVE_ROW_ID, 'a reading note names a sensitive-code row'),
  note: z.string().trim().min(1),
});

/**
 * The run's recommended disposition of each queue row and its reading note on each sensitive-code row,
 * `recommendations.json` in the run directory.
 */
export const RecommendationsSchema = z
  .strictObject({
    items: z.array(QueueEntrySchema),
    reading: z.array(ReadingNoteSchema).optional(),
  })
  .superRefine((file, context) => {
    checkEntries(file.items, context);
    checkSensitiveEntries(file.items, context);
    checkReadingNotes(file.reading ?? [], context);
  });

/** A challenger's verdict on one finding row's recommendation, with the disposition and severity it would set. */
export const ChallengeItemSchema = z.strictObject({
  row: RowIdSchema.regex(/^M\d{2,}$/, 'a challenge names a finding row'),
  verdict: z.enum(['agree', 'disagree']),
  disposition: z
    .enum(QUEUE_DISPOSITIONS)
    .optional()
    .describe(
      'Required on `disagree`, absent on `agree`; `changed` adds likelihood and impact, `consolidated` adds `into`.',
    ),
  likelihood: ScoreSchema.optional(),
  impact: ScoreSchema.optional(),
  condition: z.string().min(1).nullable().optional(),
  into: IntoSchema,
  argument: z.string().trim().min(1).describe('The argument against the recommendation, in one or two sentences.'),
  evidence: z
    .array(z.string().regex(/^[^\s:][^:]*:\d+(?:-\d+)?$/, 'expected file:line or file:start-end'))
    .min(1)
    .describe('Each tree-relative location that the challenger read, as `file:line` or `file:start-end`.'),
});

/** One challenger's verdicts on its batch's finding rows, `challenges/challenge-{nn}.json` in the run directory. */
export const ChallengeSchema = z
  .strictObject({
    items: z.array(ChallengeItemSchema),
  })
  .superRefine((file, context) => {
    const rows = new Set<string>();
    for (const [index, item] of file.items.entries()) {
      if (rows.has(item.row)) {
        context.addIssue({ code: 'custom', path: ['items', index, 'row'], message: `duplicate row ${item.row}` });
      }
      rows.add(item.row);
      const issue = findChallengeSeverityIssue(item) ?? findConsolidationIssue(item);
      if (issue !== undefined) context.addIssue({ code: 'custom', path: ['items', index], message: issue });
    }
  });

/** The fields of a guide that list line ranges. */
const GUIDE_RANGE_KEYS = ['decisions', 'reliedOnBy'] as const;

/** A line range of one file, both ends inclusive. */
const LineRangeShape = {
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
};

/** What one sensitive file does and where it makes its security decisions, without a judgment of the file. */
export const GuideSchema = z.strictObject({
  purpose: z.string().trim().min(1).describe('What the file does, in one sentence.'),
  decisions: z
    .array(z.strictObject({ ...LineRangeShape, why: z.string().trim().min(1) }))
    .describe('Each line range that makes a security decision, with one line on why.'),
  reliedOnBy: z
    .array(
      z.strictObject({
        ...LineRangeShape,
        check: z.string().trim().min(1),
        items: z.array(z.string().regex(/^M\d{2,}$/)).min(1),
      }),
    )
    .describe('Each check in the file on which findings located in other files rely, with those findings.'),
});

/** One reading-guide agent's guides to its batch's files, `reading-guides/guide-{nn}.json` in the run directory. */
export const ReadingGuideSchema = z
  .strictObject({
    files: z.array(GuideSchema.extend({ file: z.string().min(1) })),
  })
  .superRefine((guide, context) => {
    const files = new Set<string>();
    for (const [index, entry] of guide.files.entries()) {
      if (files.has(entry.file)) {
        context.addIssue({ code: 'custom', path: ['files', index, 'file'], message: `duplicate file ${entry.file}` });
      }
      files.add(entry.file);
      for (const key of GUIDE_RANGE_KEYS) {
        const ranges = entry[key];
        for (const [rangeIndex, range] of ranges.entries()) {
          if (range.endLine < range.startLine) {
            context.addIssue({
              code: 'custom',
              path: ['files', index, key, rangeIndex, 'endLine'],
              message: 'is below startLine',
            });
          }
        }
      }
    }
  });

export type Challenge = z.infer<typeof ChallengeSchema>;

export type ChallengeItem = z.infer<typeof ChallengeItemSchema>;

export type Guide = z.infer<typeof GuideSchema>;

export type QueueDisposition = (typeof QUEUE_DISPOSITIONS)[number];

export type QueueEntry = z.infer<typeof QueueEntrySchema>;

export type ReadingGuide = z.infer<typeof ReadingGuideSchema>;

export type ReadingNote = z.infer<typeof ReadingNoteSchema>;

export type Recommendations = z.infer<typeof RecommendationsSchema>;

/**
 * Returns why a challenge item's verdict, disposition, and severity disagree, or undefined: An `agree` takes no
 * disposition or severity, a `disagree` needs a disposition, and only `changed` takes one, with likelihood and impact.
 */
export function findChallengeSeverityIssue(item: Omit<ChallengeItem, 'row'>): string | undefined {
  const hasAnySeverity = item.likelihood !== undefined || item.impact !== undefined || item.condition !== undefined;
  if (item.verdict === 'agree') {
    return item.disposition !== undefined || hasAnySeverity ? '`agree` takes no disposition or severity' : undefined;
  }
  if (item.disposition === undefined) return '`disagree` needs a disposition';
  const hasSeverity = item.likelihood !== undefined && item.impact !== undefined;
  if (item.disposition === 'changed' && !hasSeverity) return '`changed` needs likelihood and impact';
  if (item.disposition !== 'changed' && hasAnySeverity) return 'only `changed` takes a severity';
  return undefined;
}

/**
 * Returns why an entry's or a challenge item's `into` disagrees with its disposition, or undefined: `consolidated`
 * needs `into`, which names neither its own row nor one row twice, and every other disposition takes none.
 */
export function findConsolidationIssue(entry: {
  row?: string;
  disposition?: QueueDisposition | undefined;
  into?: readonly string[] | undefined;
}): string | undefined {
  const { row, disposition, into } = entry;
  if (disposition !== 'consolidated') return into === undefined ? undefined : 'only `consolidated` takes `into`';
  if (into === undefined) return '`consolidated` needs `into`';
  if (row !== undefined && into.includes(row)) return `${row} cannot be consolidated into itself`;
  if (new Set(into).size !== into.length) return '`into` names a row twice';
  return undefined;
}

/** Returns why an entry's disposition and severity disagree, or undefined: Only `changed` takes a full severity. */
export function findEntrySeverityIssue(entry: Omit<QueueEntry, 'row'>): string | undefined {
  if (entry.disposition === 'changed') {
    return entry.likelihood === undefined || entry.impact === undefined
      ? '`changed` needs likelihood and impact'
      : undefined;
  }
  const hasAnySeverity = entry.likelihood !== undefined || entry.impact !== undefined || entry.condition !== undefined;
  return hasAnySeverity ? 'only `changed` takes a severity' : undefined;
}

/** Refuses a row named twice, and a severity that disagrees with its disposition. */
export function checkEntries(entries: readonly QueueEntry[], context: z.RefinementCtx): void {
  const rows = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (rows.has(entry.row)) {
      context.addIssue({ code: 'custom', path: ['items', index, 'row'], message: `duplicate row ${entry.row}` });
    }
    rows.add(entry.row);
    const issue = findEntrySeverityIssue(entry) ?? findConsolidationIssue(entry);
    if (issue !== undefined) context.addIssue({ code: 'custom', path: ['items', index], message: issue });
  }
}

// region | Helpers

/** Refuses a reading note for a row named twice. */
function checkReadingNotes(notes: readonly ReadingNote[], context: z.RefinementCtx): void {
  const rows = new Set<string>();
  for (const [index, note] of notes.entries()) {
    if (rows.has(note.row)) {
      context.addIssue({ code: 'custom', path: ['reading', index, 'row'], message: `duplicate row ${note.row}` });
    }
    rows.add(note.row);
  }
}

/** Refuses a recommended disposition of a sensitive-code row, whose reading only the reviewer attests. */
function checkSensitiveEntries(entries: readonly QueueEntry[], context: z.RefinementCtx): void {
  for (const [index, entry] of entries.entries()) {
    if (SENSITIVE_ROW_ID.test(entry.row)) {
      context.addIssue({
        code: 'custom',
        path: ['items', index, 'row'],
        message: `${entry.row} is sensitive code, whose reading only the reviewer attests; give it a reading note instead`,
      });
    }
  }
}

// endregion | Helpers

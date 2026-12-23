/** The deliverable reviewer's report at stage 6, and its check against the deliverable's text. */
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { CommandError } from './command-error.ts';
import { readInput } from './read-input.ts';

/** The kinds of point that the deliverable reviewer raises. */
export const DELIVERABLE_REVIEW_KINDS = [
  'unsupported-claim',
  'ineffective-fix',
  'unclear-limit',
  'overstated-scope',
  'uncited-term',
  'process-wording',
  'client-question',
] as const;

/** One point of the review: what a client reader of the deliverable would object to or ask. */
const PointSchema = z.strictObject({
  id: z.string().regex(/^P\d{2,}$/, 'expected P followed by two or more digits'),
  kind: z.enum(DELIVERABLE_REVIEW_KINDS),
  section: z
    .string()
    .trim()
    .min(1)
    .describe("The deliverable heading under which the text appears; for an `uncited-term`, the citation's field."),
  quote: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .describe('The text that the point concerns, verbatim from the deliverable text; null only for a client-question.'),
  concern: z.string().trim().min(1).describe('What a client reader would object to or ask.'),
  suggestion: z.string().trim().min(1).nullable().describe('The change that would resolve the point, or null.'),
});

/** The deliverable reviewer's report, `deliverable-review/review.json` in the run directory. */
export const DeliverableReviewSchema = z
  .strictObject({ points: z.array(PointSchema) })
  .superRefine((review, context) => {
    const ids = new Set<string>();
    for (const [index, point] of review.points.entries()) {
      if (ids.has(point.id)) {
        context.addIssue({ code: 'custom', path: ['points', index, 'id'], message: `duplicate ID ${point.id}` });
      }
      ids.add(point.id);
      if (point.quote === null && point.kind !== 'client-question') {
        context.addIssue({ code: 'custom', path: ['points', index, 'quote'], message: `a ${point.kind} needs one` });
      }
    }
  });

export type DeliverableReview = z.infer<typeof DeliverableReviewSchema>;

/**
 * Validates the review `file` and refuses one with a quote that the deliverable's `text` does not contain, comparing
 * both with each run of whitespace collapsed to one space.
 */
export function validateDeliverableReview(file: string, text: string): void {
  const review = readInput(file, DeliverableReviewSchema);
  const content = collapseWhitespace(readText(text));
  const missing = review.points
    .filter(({ quote }) => quote !== null && !content.includes(collapseWhitespace(quote)))
    .map(({ id }) => id);
  if (missing.length > 0) {
    throw new CommandError(
      'invalid-input',
      `${file}: the deliverable text does not contain the quote of ${missing.join(', ')}`,
    );
  }
}

// region | Helpers

/** Replaces each run of whitespace with one space. */
function collapseWhitespace(value: string): string {
  return value.replaceAll(/\s+/g, ' ').trim();
}

/** Reads the deliverable's text, refusing a file that cannot be read as `invalid-input`. */
function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new CommandError('invalid-input', `${file} cannot be read`);
  }
}

// endregion | Helpers

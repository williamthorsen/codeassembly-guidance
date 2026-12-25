/** The schemas of the run's recommended dispositions of its findings, and of the developer's dispositions. */
import { z } from 'zod';

import { CONVERSATION_ID, FINDING_ID, SLUG, TEXT, THEME_ID } from './schema-patterns.ts';
import { DISPOSITIONS, IMPACT_LEVELS, STRENGTHS } from './schemas.ts';

const ChangeFields = {
  strength: z.enum(STRENGTHS).optional(),
  impact: z.enum(IMPACT_LEVELS).optional(),
  claim: TEXT.optional(),
  meaning: TEXT.optional(),
};

const CHANGE_ERROR = 'a changed disposition sets strength, impact, claim, or meaning';

const MEANING_ERROR = 'a restated claim restates its meaning';

/** Requires a changed disposition to change the evidence strength, the impact, the claim, or the meaning. */
function hasChange(entry: {
  disposition: string;
  strength?: string | undefined;
  impact?: string | undefined;
  claim?: string | undefined;
  meaning?: string | undefined;
}): boolean {
  return (
    entry.disposition !== 'changed' ||
    [entry.strength, entry.impact, entry.claim, entry.meaning].some((value) => value !== undefined)
  );
}

/** One quoted excerpt, named by its finding, its source, its theme, and its conversation. */
const ExcerptReferenceSchema = z.strictObject({
  finding: FINDING_ID,
  source: SLUG,
  theme: THEME_ID,
  conversation: CONVERSATION_ID,
});

export type ExcerptReference = z.infer<typeof ExcerptReferenceSchema>;

/** A list of quoted excerpts in which an excerpt appears once. */
const EXCERPT_REFERENCES = z
  .array(ExcerptReferenceSchema)
  .refine((excerpts) => new Set(excerpts.map(keyExcerpt)).size === excerpts.length, {
    error: 'an excerpt appears twice in one list',
  });

/** Returns the key that identifies a quoted excerpt within a run. */
export function keyExcerpt(excerpt: ExcerptReference): string {
  return [excerpt.finding, excerpt.source, excerpt.theme, excerpt.conversation].join(':');
}

/** Requires an entry that restates the claim to restate the meaning, which explains the claim. */
function hasMeaningForClaim(entry: { claim?: string | undefined; meaning?: string | undefined }): boolean {
  return entry.claim === undefined || entry.meaning !== undefined;
}

/**
 * The run's recommended disposition of each finding, and the quoted excerpts that it recommends removing because they
 * contain a person's name.
 */
export const RecommendationsSchema = z.strictObject({
  recommendations: z.array(
    z
      .strictObject({ finding: FINDING_ID, disposition: z.enum(DISPOSITIONS), reason: TEXT, ...ChangeFields })
      .refine(hasChange, { error: CHANGE_ERROR })
      .refine(hasMeaningForClaim, { error: MEANING_ERROR, path: ['meaning'] }),
  ),
  removeExcerpts: EXCERPT_REFERENCES.default([]),
});

/**
 * The developer's disposition of each finding. `excerptReview` is present once the developer has read every quoted
 * excerpt for a person's name, and lists the excerpts that the developer removed.
 */
export const DispositionsSchema = z.strictObject({
  reviewer: TEXT,
  excerptReview: z.strictObject({ removed: EXCERPT_REFERENCES }).optional(),
  dispositions: z.array(
    z
      .strictObject({
        finding: FINDING_ID,
        disposition: z.enum(DISPOSITIONS),
        reason: TEXT,
        asRecommended: z.boolean(),
        ...ChangeFields,
      })
      .refine(hasChange, { error: CHANGE_ERROR })
      .refine(hasMeaningForClaim, { error: MEANING_ERROR, path: ['meaning'] }),
  ),
});

export type Dispositions = z.infer<typeof DispositionsSchema>;

export type Recommendations = z.infer<typeof RecommendationsSchema>;

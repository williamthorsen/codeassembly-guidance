/** The schema of the report notes that stage 6 of a customer-insights run writes. */
import { z } from 'zod';

import { FINDING_ID, SLUG, TEXT } from './schema-patterns.ts';

/** Who can answer an open question of the report notes. */
export const ADDRESSEES = ['product-owner', 'source'] as const;

/** A list of finding IDs in which an ID appears once. */
const FINDING_IDS = z
  .array(FINDING_ID)
  .refine((ids) => new Set(ids).size === ids.length, { error: 'a finding ID appears twice in one list' });

/**
 * The run's client texts that the report states: the summary, the answer to each research question, a caveat per
 * finding, the study's terms and limitations, the recommendations, and the open questions, each naming its findings
 * through an ID list rather than in its text.
 */
export const ReportNotesSchema = z.strictObject({
  executiveSummary: TEXT,
  researchQuestions: z.array(z.strictObject({ question: TEXT, answer: TEXT, findings: FINDING_IDS })).min(1),
  caveats: z
    .array(z.strictObject({ finding: FINDING_ID, caveat: TEXT.nullable() }))
    .refine((caveats) => new Set(caveats.map((entry) => entry.finding)).size === caveats.length, {
      error: 'a finding has two caveat entries',
    }),
  terms: z.array(z.strictObject({ term: TEXT, definition: TEXT, findings: FINDING_IDS })),
  studyLimitations: z.array(TEXT),
  recommendations: z.array(z.strictObject({ recommendation: TEXT, findings: FINDING_IDS })),
  openQuestions: z.array(z.strictObject({ question: TEXT, addressee: z.enum(ADDRESSEES), findings: FINDING_IDS })),
  sections: z.record(SLUG, TEXT).default({}),
});

export type ReportNotes = z.infer<typeof ReportNotesSchema>;

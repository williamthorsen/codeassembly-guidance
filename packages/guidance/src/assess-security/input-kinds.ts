import { DeliverableReviewSchema } from './deliverable-review.ts';
import { LensReportSchema, RefutationSchema } from './input-schemas.ts';
import { ChallengeSchema, ReadingGuideSchema, RecommendationsSchema } from './queue-input-schemas.ts';
import { ConsolidationsSchema, DispositionsSchema, FindingTextsSchema } from './report-input-schemas.ts';
import { ReportNotesSchema } from './report-notes-schemas.ts';

/** The schema of each kind of file that the review's agents and the reviewer write. */
export const INPUT_KINDS = {
  challenge: ChallengeSchema,
  consolidations: ConsolidationsSchema,
  'deliverable-review': DeliverableReviewSchema,
  dispositions: DispositionsSchema,
  'finding-texts': FindingTextsSchema,
  'lens-report': LensReportSchema,
  'reading-guide': ReadingGuideSchema,
  recommendations: RecommendationsSchema,
  refutation: RefutationSchema,
  'report-notes': ReportNotesSchema,
} as const;

/** The schemas of the files that a customer-insights run writes, by the kind that `validate` and `schema` take. */

import { CodebookSchema, CodingAssignmentsSchema, CodingsSchema, ThemesSchema } from './coding-schemas.ts';
import { PreparationSchema } from './conversation-schemas.ts';
import { AggregatePlanSchema, ClassificationSchema, ProfileSchema, TestAccountsSchema } from './dump-schemas.ts';
import { FindingsSchema, LensFindingsSchema, RefutationSchema } from './finding-schemas.ts';
import { DispositionsSchema, RecommendationsSchema } from './recommendation-schemas.ts';
import { ReportNotesSchema } from './report-notes-schemas.ts';
import { AnswersSchema, CoverageSchema, FlagsSchema, InputsSchema, QuestionPlanSchema } from './schemas.ts';

/** The file kinds that `validate` and `schema` take. */
export const FILE_KINDS = {
  'aggregate-plan': AggregatePlanSchema,
  answers: AnswersSchema,
  classification: ClassificationSchema,
  codebook: CodebookSchema,
  'coding-assignments': CodingAssignmentsSchema,
  codings: CodingsSchema,
  coverage: CoverageSchema,
  dispositions: DispositionsSchema,
  findings: FindingsSchema,
  flags: FlagsSchema,
  inputs: InputsSchema,
  'lens-findings': LensFindingsSchema,
  preparation: PreparationSchema,
  profile: ProfileSchema,
  'question-plan': QuestionPlanSchema,
  recommendations: RecommendationsSchema,
  refutation: RefutationSchema,
  'report-notes': ReportNotesSchema,
  'test-accounts': TestAccountsSchema,
  themes: ThemesSchema,
} as const;

export type FileKind = keyof typeof FILE_KINDS;

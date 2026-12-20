/**
 * The records of a security review's run, one per line of `records.jsonl`, from which the chain of a review and its
 * retests derives each finding's status. `docs/security-retest-design.md` states the design.
 */
import { z } from 'zod';

import {
  ACCEPTANCE_DECISIONS,
  ApprovedLocationsSchema,
  ChallengeItemSchema,
  findChallengeSeverityIssue,
  findConsolidationIssue,
  findEntrySeverityIssue,
  FINDING_TITLE_MAX_LENGTH,
  FindingReferenceSchema,
  FOLLOW_UP_OUTCOMES,
  LocationsSchema,
  QueueEntrySchema,
  RefutationSchema,
  ScoreSchema,
  SEVERITIES,
  startsAtPrimary,
  WeaknessSchema,
} from './input-schemas.ts';

/** A record's ID within its run: `r-{n}`, counted from 1 in the order of `records.jsonl`. */
export const RecordIdSchema = z.string().regex(/^r-[1-9]\d*$/, 'expected r- followed by a number');

/** A finding's ID, unique across the chain: `M` followed by two or more digits. */
export const FindingIdSchema = z.string().regex(/^M\d{2,}$/, 'expected M followed by two or more digits');

/** An observation's ID, unique within its run: `O` followed by two or more digits. */
export const ObservationIdSchema = z.string().regex(/^O\d{2,}$/, 'expected O followed by two or more digits');

/** The record types that `record` appends; the helper's `match` and `seal` append the only others. */
export const APPENDED_RECORD_TYPES = [
  'run',
  'observation',
  'refutation',
  'recommendation',
  'challenge',
  'observation-ruling',
  'follow-up',
  'acceptance',
  'finding-text',
] as const;

export const AUTHOR_KINDS = ['person', 'agent'] as const;

export const MATCH_KINDS = ['link', 'outside-export'] as const;

/** Who wrote a record. */
const AuthorSchema = z.strictObject({
  kind: z.enum(AUTHOR_KINDS),
  name: z.string().trim().min(1),
});

const SupersedesSchema = RecordIdSchema.nullable().describe(
  'The earlier ruling, follow-up, acceptance, or finding text of the same run and subject that this record replaces before the seal, or null.',
);

/** What an observation states about a flaw at its run's commit, which a minted finding keeps as its evidence. */
const ObservationEvidenceShape = {
  observation: ObservationIdSchema,
  label: z.string().min(1),
  entry: z.string().min(1).describe('The lens entry under which the flaw falls.'),
  file: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive().nullable(),
  locations: LocationsSchema.optional().describe(
    'Every location of the flaw, the primary location first, each with the lens findings that report it there.',
  ),
  flaw: z.string().min(1),
  attackPath: z.string().min(1),
  fix: z.string().min(1),
  references: z.array(z.string().min(1)),
  sources: z.array(FindingReferenceSchema).describe('Each lens finding that reports the flaw, as `{report}/{id}`.'),
  carriedFrom: FindingIdSchema.nullable().describe(
    'The earlier finding that this observation restates against the current code, or null for a lens observation.',
  ),
};

export const ObservationEvidenceSchema = z.strictObject(ObservationEvidenceShape).superRefine(checkObservation);

const RefutationShape = {
  observation: ObservationIdSchema,
  ...RefutationSchema.shape.items.element.omit({ item: true }).shape,
};

const RecommendationShape = { observation: ObservationIdSchema, ...QueueEntrySchema.omit({ row: true }).shape };

const ChallengeShape = { observation: ObservationIdSchema, ...ChallengeItemSchema.omit({ row: true }).shape };

const RulingSchema = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('confirmed'),
    likelihood: ScoreSchema,
    impact: ScoreSchema,
    condition: z.string().min(1).nullable(),
  }),
  z.strictObject({ decision: z.literal('rejected') }),
  z.strictObject({
    decision: z.literal('consolidated'),
    into: z.array(ObservationIdSchema).min(1).describe('Each observation that absorbs this one.'),
  }),
]);

const ObservationRulingShape = {
  observation: ObservationIdSchema,
  ruling: RulingSchema,
  reason: z.string().trim().min(1),
  supersedes: SupersedesSchema,
};

const FollowUpShape = {
  finding: FindingIdSchema,
  outcome: z.enum(FOLLOW_UP_OUTCOMES),
  observation: ObservationIdSchema.nullable().describe(
    'The observation of this run that the outcome rests on: required by `open`, `fixed`, and `false-positive`.',
  ),
  duplicateOf: FindingIdSchema.nullable().describe('The finding that `duplicate-of` names, and null otherwise.'),
  reason: z.string().trim().min(1),
  supersedes: SupersedesSchema,
};

/** The client's decision on the risk of an earlier finding, which the reviewer transcribes. */
const AcceptanceShape = {
  finding: FindingIdSchema,
  decision: z.enum(ACCEPTANCE_DECISIONS),
  decidedBy: z.string().trim().min(1).describe('The person at the client who made the decision.'),
  decidedOn: z.iso.date().describe('The date of the decision.'),
  severity: z
    .enum(SEVERITIES)
    .nullable()
    .describe('The severity accepted: required by `accepted`, and null for `withdrawn`.'),
  supersedes: SupersedesSchema,
};

/** The client-facing text of the finding that an observation reports, which the reviewer approves. */
const FindingTextShape = {
  observation: ObservationIdSchema,
  title: z.string().trim().min(1).max(FINDING_TITLE_MAX_LENGTH),
  description: z.string().trim().min(1).describe('The flaw in plain words, leading with its consequence.'),
  attackPath: z.string().trim().min(1),
  fix: z.string().trim().min(1),
  locations: ApprovedLocationsSchema.optional().describe(
    "Every location that the client was given, the primary location first, in place of the evidence's locations.",
  ),
  weakness: WeaknessSchema.optional().describe('The weakness that the client was given for the finding.'),
  supersedes: SupersedesSchema,
};

/** An advisory match of an earlier finding, which the reviewer's follow-up confirms or overrides. */
const MatchShape = {
  kind: z.enum(MATCH_KINDS),
  finding: FindingIdSchema,
  observation: ObservationIdSchema.nullable().describe(
    "The observation of this run that reports the finding's flaw: required by `link`, and null for `outside-export`.",
  ),
  reason: z.string().trim().min(1),
};

/** A match record as `match` gives it to the records, without the ID and the time that the append assigns. */
export const MatchRecordInputSchema = z
  .strictObject({ type: z.literal('match'), by: AuthorSchema, ...MatchShape })
  .superRefine(checkMatch);

/** The fields that `record` assigns to every record. */
const StoredShape = {
  id: RecordIdSchema,
  at: z.iso.datetime(),
};

/** The run that this run follows up, as `record` resolves it from the path that the run record names. */
const PredecessorSchema = z.strictObject({
  path: z.string().min(1).describe('The absolute path of the predecessor run directory.'),
  runId: z.uuid(),
});

const RunShape = {
  commit: z.string().min(1),
  scope: z.array(z.string().min(1)).min(1),
  exclude: z.array(z.string().min(1)),
};

/** A record as its writer gives it to `record`, without the ID, the time, and the run's ID that `record` assigns. */
export const RecordInputSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('run'),
    by: AuthorSchema,
    ...RunShape,
    predecessor: z.string().min(1).nullable().describe("The predecessor run directory's path, or null."),
  }),
  z
    .strictObject({ type: z.literal('observation'), by: AuthorSchema, ...ObservationEvidenceShape })
    .superRefine(checkObservation),
  z.strictObject({ type: z.literal('refutation'), by: AuthorSchema, ...RefutationShape }),
  z
    .strictObject({ type: z.literal('recommendation'), by: AuthorSchema, ...RecommendationShape })
    .superRefine(checkRecommendation),
  z.strictObject({ type: z.literal('challenge'), by: AuthorSchema, ...ChallengeShape }).superRefine(checkChallenge),
  z
    .strictObject({ type: z.literal('observation-ruling'), by: AuthorSchema, ...ObservationRulingShape })
    .superRefine(checkPersonAuthor),
  z.strictObject({ type: z.literal('follow-up'), by: AuthorSchema, ...FollowUpShape }).superRefine(checkFollowUp),
  z.strictObject({ type: z.literal('acceptance'), by: AuthorSchema, ...AcceptanceShape }).superRefine(checkAcceptance),
  z
    .strictObject({ type: z.literal('finding-text'), by: AuthorSchema, ...FindingTextShape })
    .superRefine(checkPersonAuthor),
]);

/** One line of `records.jsonl`. */
export const StoredRecordSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...StoredShape,
    type: z.literal('run'),
    by: AuthorSchema,
    runId: z.uuid(),
    ...RunShape,
    predecessor: PredecessorSchema.nullable(),
  }),
  z
    .strictObject({ ...StoredShape, type: z.literal('observation'), by: AuthorSchema, ...ObservationEvidenceShape })
    .superRefine(checkObservation),
  z.strictObject({ ...StoredShape, type: z.literal('refutation'), by: AuthorSchema, ...RefutationShape }),
  z
    .strictObject({ ...StoredShape, type: z.literal('recommendation'), by: AuthorSchema, ...RecommendationShape })
    .superRefine(checkRecommendation),
  z
    .strictObject({ ...StoredShape, type: z.literal('challenge'), by: AuthorSchema, ...ChallengeShape })
    .superRefine(checkChallenge),
  z
    .strictObject({
      ...StoredShape,
      type: z.literal('observation-ruling'),
      by: AuthorSchema,
      ...ObservationRulingShape,
    })
    .superRefine(checkPersonAuthor),
  z
    .strictObject({ ...StoredShape, type: z.literal('follow-up'), by: AuthorSchema, ...FollowUpShape })
    .superRefine(checkFollowUp),
  z
    .strictObject({ ...StoredShape, type: z.literal('acceptance'), by: AuthorSchema, ...AcceptanceShape })
    .superRefine(checkAcceptance),
  z
    .strictObject({ ...StoredShape, type: z.literal('finding-text'), by: AuthorSchema, ...FindingTextShape })
    .superRefine(checkPersonAuthor),
  z.strictObject({ ...StoredShape, type: z.literal('match'), by: AuthorSchema, ...MatchShape }).superRefine(checkMatch),
  z.strictObject({
    ...StoredShape,
    type: z.literal('seal'),
    by: AuthorSchema,
    minted: z
      .array(
        z.strictObject({
          finding: FindingIdSchema,
          observation: ObservationIdSchema,
          evidence: ObservationEvidenceSchema.describe("The minting observation's fields, as the finding's evidence."),
        }),
      )
      .describe('Each finding that the seal mints from a confirmed observation that no follow-up cites.'),
  }),
]);

export type Author = z.infer<typeof AuthorSchema>;
export type FollowUpOutcome = (typeof FOLLOW_UP_OUTCOMES)[number];
export type MatchKind = (typeof MATCH_KINDS)[number];
export type MatchRecordInput = z.infer<typeof MatchRecordInputSchema>;
export type ObservationEvidence = z.infer<typeof ObservationEvidenceSchema>;
export type RecordInput = z.infer<typeof RecordInputSchema>;
export type RecordType = StoredRecord['type'];
export type StoredRecord = z.infer<typeof StoredRecordSchema>;
export type StoredRecordOf<Type extends RecordType> = Extract<StoredRecord, { type: Type }>;

// region | Helpers

/** Refuses an acceptance that an agent wrote, an `accepted` without a severity, and a `withdrawn` with one. */
function checkAcceptance(
  record: z.infer<z.ZodObject<typeof AcceptanceShape>> & { by: Author },
  context: z.RefinementCtx,
): void {
  checkPersonAuthor(record, context);
  if (record.decision === 'accepted' && record.severity === null) {
    context.addIssue({ code: 'custom', path: ['severity'], message: '`accepted` needs the severity accepted' });
  }
  if (record.decision === 'withdrawn' && record.severity !== null) {
    context.addIssue({ code: 'custom', path: ['severity'], message: '`withdrawn` takes no severity' });
  }
}

/** Refuses an advisory challenge whose verdict, disposition, and severity disagree. */
function checkChallenge(record: z.infer<z.ZodObject<typeof ChallengeShape>>, context: z.RefinementCtx): void {
  const issue = findChallengeSeverityIssue(record) ?? findConsolidationIssue(withRow(record));
  if (issue !== undefined) context.addIssue({ code: 'custom', path: [], message: issue });
}

/**
 * Refuses a follow-up that an agent wrote, and one whose outcome disagrees with what it links: `open`, `fixed`, and
 * `false-positive` link an observation, `not-retested` links nothing, and `duplicate-of` names another finding.
 */
function checkFollowUp(
  record: z.infer<z.ZodObject<typeof FollowUpShape>> & { by: Author },
  context: z.RefinementCtx,
): void {
  checkPersonAuthor(record, context);
  function issue(path: string, message: string): void {
    context.addIssue({ code: 'custom', path: [path], message });
  }
  const linksObservation = record.outcome !== 'not-retested' && record.outcome !== 'duplicate-of';
  if (linksObservation && record.observation === null)
    issue('observation', `\`${record.outcome}\` needs an observation`);
  if (!linksObservation && record.observation !== null) {
    issue('observation', `\`${record.outcome}\` takes no observation`);
  }
  if (record.outcome === 'duplicate-of') {
    if (record.duplicateOf === null) issue('duplicateOf', '`duplicate-of` needs the finding that it duplicates');
    else if (record.duplicateOf === record.finding) issue('duplicateOf', 'a finding cannot duplicate itself');
  } else if (record.duplicateOf !== null) {
    issue('duplicateOf', 'only `duplicate-of` names a duplicate');
  }
}

/** Refuses a link without an observation, and an `outside-export` match with one. */
function checkMatch(record: z.infer<z.ZodObject<typeof MatchShape>>, context: z.RefinementCtx): void {
  if (record.kind === 'link' && record.observation === null) {
    context.addIssue({ code: 'custom', path: ['observation'], message: 'a link needs an observation' });
  }
  if (record.kind === 'outside-export' && record.observation !== null) {
    context.addIssue({ code: 'custom', path: ['observation'], message: '`outside-export` takes no observation' });
  }
}

/** Refuses an end line above the start line, and an observation that neither a lens reports nor a finding carries. */
function checkObservation(
  observation: z.infer<z.ZodObject<typeof ObservationEvidenceShape>>,
  context: z.RefinementCtx,
): void {
  if (observation.endLine !== null && observation.endLine < observation.startLine) {
    context.addIssue({ code: 'custom', path: ['endLine'], message: 'is below startLine' });
  }
  if (observation.locations !== undefined && !startsAtPrimary(observation.locations, observation)) {
    context.addIssue({
      code: 'custom',
      path: ['locations'],
      message: 'starts at a location other than the primary one',
    });
  }
  if (observation.sources.length === 0 && observation.carriedFrom === null) {
    context.addIssue({ code: 'custom', path: ['sources'], message: 'a lens observation names its sources' });
  }
}

/**
 * Refuses a ruling, a follow-up, an acceptance, or a finding text that an agent wrote, because only a person rules,
 * transcribes, or approves.
 */
function checkPersonAuthor(record: { by: Author }, context: z.RefinementCtx): void {
  if (record.by.kind !== 'person') {
    context.addIssue({ code: 'custom', path: ['by', 'kind'], message: 'only a person rules' });
  }
}

/** Refuses an advisory recommendation whose disposition and severity disagree. */
function checkRecommendation(record: z.infer<z.ZodObject<typeof RecommendationShape>>, context: z.RefinementCtx): void {
  const issue = findEntrySeverityIssue(record) ?? findConsolidationIssue(withRow(record));
  if (issue !== undefined) context.addIssue({ code: 'custom', path: [], message: issue });
}

/** Returns a record's fields with the ID of its observation's finding row, `M{nn}` for `O{nn}`. */
function withRow<Record extends { observation: string }>(record: Record): Record & { row: string } {
  return { ...record, row: `M${record.observation.slice(1)}` };
}

// endregion | Helpers

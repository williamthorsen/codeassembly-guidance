/**
 * What an observation states about a flaw at its run's commit: the fields of an observation record and of a minted
 * finding's evidence.
 */
import { z } from 'zod';

import { FindingReferenceSchema, LocationsSchema, startsAtPrimary } from './input-schemas.ts';
import { FindingIdSchema, ObservationIdSchema } from './record-ids.ts';

/** What an observation states about a flaw at its run's commit, which a minted finding keeps as its evidence. */
export const ObservationEvidenceShape = {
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
  addedBy: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('The reviewer who added the flaw to the queue at stage 5; absent from a lens or carried observation.'),
};

export const ObservationEvidenceSchema = z.strictObject(ObservationEvidenceShape).superRefine(checkObservation);

export type ObservationEvidence = z.infer<typeof ObservationEvidenceSchema>;

/**
 * Refuses an end line above the start line, an observation that neither a lens reports, a finding carries, nor a
 * reviewer adds, and one that a reviewer adds with lens sources or a carried finding.
 */
export function checkObservation(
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
  if (observation.addedBy !== undefined) {
    if (observation.sources.length > 0 || observation.carriedFrom !== null) {
      context.addIssue({
        code: 'custom',
        path: ['addedBy'],
        message: 'an added observation has no lens sources and carries no finding',
      });
    }
  } else if (observation.sources.length === 0 && observation.carriedFrom === null) {
    context.addIssue({ code: 'custom', path: ['sources'], message: 'a lens observation names its sources' });
  }
}

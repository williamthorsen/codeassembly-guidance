/** The documents that the security-review helper reads and writes: the run record and its sections. */
import { z } from 'zod';

/** The version of the security-review brief that the helper implements. */
export const BRIEF_VERSION = 2;

export const STAGE_NUMBERS = ['0', '1', '2', '3', '4', '5', '6'] as const;

export const StageTimesSchema = z.strictObject({
  start: z.string().optional(),
  end: z.string().optional(),
});

/**
 * The run record. It is loose so that a command that rewrites it keeps the sections written by commands that this
 * schema does not describe.
 */
export const RunRecordSchema = z.looseObject({
  briefVersion: z.literal(BRIEF_VERSION),
  stages: z.partialRecord(z.enum(STAGE_NUMBERS), StageTimesSchema),
});

export type RunRecord = z.infer<typeof RunRecordSchema>;
export type StageNumber = (typeof STAGE_NUMBERS)[number];
export type StageTimes = z.infer<typeof StageTimesSchema>;

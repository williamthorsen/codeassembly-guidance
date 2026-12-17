/** The documents that the security-review helper reads and writes: the run record and its sections. */
import { z } from 'zod';

/** The version of the security-review brief that the helper implements. */
export const BRIEF_VERSION = 2;

export const STAGE_NUMBERS = ['0', '1', '2', '3', '4', '5', '6'] as const;

export const ExportRecordSchema = z.strictObject({
  commit: z.string().regex(/^[0-9a-f]{40,64}$/),
  root: z.string().min(1),
  scope: z.array(z.string().min(1)).min(1),
  exclude: z.array(z.string().min(1)),
  out: z.string().min(1),
  files: z.array(z.string().min(1)),
});

export const DISPOSITIONS = ['lead', 'out-of-scope', 'dismissed'] as const;

export const TOOL_STATUSES = ['ran', 'not-run', 'failed'] as const;

/** One saved scanner result, projected from the tool's report through an allowlist of fields. */
export const ScanResultSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z-]*-\d{2,}$/),
  tool: z.string().min(1),
  rule: z.string().min(1),
  file: z.string().min(1).nullable(),
  startLine: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  commit: z.string().min(1).nullable(),
  reference: z.string().min(1).nullable(),
  severity: z.string().min(1).nullable(),
  detail: z.string().min(1).nullable(),
  disposition: z.enum(DISPOSITIONS),
  reason: z.string().min(1).nullable(),
});

/** The file in which one tool's results are saved, `baseline/{tool}.json` in the run directory. */
export const ResultsFileSchema = z.strictObject({
  tool: z.string().min(1),
  results: z.array(ScanResultSchema),
});

/** One row of the run record's baseline table. */
export const ToolRecordSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().min(1).nullable(),
  route: z.string().min(1).nullable(),
  commands: z.array(z.string().min(1)),
  status: z.enum(TOOL_STATUSES),
  reason: z.string().min(1).nullable(),
  detail: z.string().min(1).nullable(),
  results: z.number().int().nonnegative(),
  output: z.string().min(1).nullable(),
});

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
  export: ExportRecordSchema.optional(),
  baseline: z.strictObject({ tools: z.array(ToolRecordSchema) }).optional(),
});

export type Disposition = (typeof DISPOSITIONS)[number];
export type ExportRecord = z.infer<typeof ExportRecordSchema>;
export type ResultsFile = z.infer<typeof ResultsFileSchema>;
export type RunRecord = z.infer<typeof RunRecordSchema>;
export type ScanResult = z.infer<typeof ScanResultSchema>;
export type StageNumber = (typeof STAGE_NUMBERS)[number];
export type StageTimes = z.infer<typeof StageTimesSchema>;
export type ToolRecord = z.infer<typeof ToolRecordSchema>;
export type ToolStatus = (typeof TOOL_STATUSES)[number];

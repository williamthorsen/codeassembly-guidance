/**
 * The probe contract: the request that `rank` sends to a kind's probe, and the one JSON shape that every probe emits,
 * whether it is the built-in record probe or a command that a policy names.
 */
import { z } from 'zod';

import { AssessmentRunSchema } from './schema.ts';
import { PROBE_WARNING_CODES } from './warning-codes.ts';

/** The version of the probe output's shape, which every probe output contains. */
export const PROBE_VERSION = 2;

/** One signal's measurement; a null value is unknown and never contributes to a score. */
export const SignalMeasurementSchema = z.strictObject({
  value: z.number().nonnegative().nullable(),
  detail: z.string().optional(),
});

export type SignalMeasurement = z.infer<typeof SignalMeasurementSchema>;

/** A warning from a probe, about one scope or the whole repository. */
export const ProbeWarningSchema = z.strictObject({
  code: z.enum(PROBE_WARNING_CODES).optional(),
  scope: z.string().optional(),
  message: z.string().min(1),
});

export type ProbeWarning = z.infer<typeof ProbeWarningSchema>;

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SECOND_PRECISION_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/**
 * A scope's last run as every probe states it, whether or not a ledger record describes it. Its ticket, when the run
 * cites one, is the ticket whose open state gates the scope.
 */
export const LastRunSchema = z.strictObject({
  time: z
    .string()
    .refine(
      (time) => (CALENDAR_DATE.test(time) || SECOND_PRECISION_UTC.test(time)) && !Number.isNaN(Date.parse(time)),
      'must be `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SSZ`',
    ),
  ticket: z.string().min(1).optional(),
});

export type LastRun = z.infer<typeof LastRunSchema>;

/** What a probe reports for one scope. */
export const ProbeScopeSchema = z.strictObject({
  scope: z.string().min(1),
  exists: z.boolean(),
  lastRun: LastRunSchema.nullable(),
  /** The ledger record of the last run, which only a probe that reads the ledger reports. */
  lastRecord: AssessmentRunSchema.optional(),
  /** The path at which `lastRecord` was taken, when the scope has since moved to `scope`. */
  movedFrom: z.string().min(1).optional(),
  signals: z.record(z.string(), SignalMeasurementSchema),
});

export type ProbeScope = z.infer<typeof ProbeScopeSchema>;

/** The output of one probe run over one clone and one kind. */
export const ProbeOutputSchema = z.strictObject({
  probeVersion: z.literal(PROBE_VERSION),
  kind: z.string().min(1),
  repository: z.string().min(1),
  scopes: z.array(ProbeScopeSchema),
  warnings: z.array(ProbeWarningSchema),
});

export type ProbeOutput = z.infer<typeof ProbeOutputSchema>;

/**
 * A signal as a probe receives it: the resolved threshold, after the machine's overrides, the globs of the paths that
 * it watches when the policy declares them, and its exclusions.
 */
export const ProbeSignalConfigSchema = z.object({
  threshold: z.number().positive(),
  include: z.array(z.string()).optional(),
  exclude: z.array(z.string()),
});

export type ProbeSignalConfig = z.infer<typeof ProbeSignalConfigSchema>;

/** The request that `rank` writes to a probe's stdin. */
export const ProbeRequestSchema = z.object({
  repositoryPath: z.string().min(1),
  repository: z.string().min(1),
  kind: z.string().min(1),
  /** The inventory's scopes; empty under the `recorded` inventory, whose scopes are those that the store holds. */
  scopes: z.array(z.string()),
  signals: z.record(z.string(), ProbeSignalConfigSchema),
});

export type ProbeRequest = z.infer<typeof ProbeRequestSchema>;

/** Parses a probe's output, returning every issue as one message when it does not conform. */
export function parseProbeOutput(value: unknown): { ok: true; output: ProbeOutput } | { ok: false; message: string } {
  const parsed = ProbeOutputSchema.safeParse(value);
  if (parsed.success) return { ok: true, output: parsed.data };
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(output)'}: ${issue.message}`);
  return { ok: false, message: issues.join('; ') };
}

/** Parses a probe request, as a probe command reads it from its stdin, returning every issue as one message. */
export function parseProbeRequest(
  value: unknown,
): { ok: true; request: ProbeRequest } | { ok: false; message: string } {
  const parsed = ProbeRequestSchema.safeParse(value);
  if (parsed.success) return { ok: true, request: parsed.data };
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(request)'}: ${issue.message}`);
  return { ok: false, message: issues.join('; ') };
}

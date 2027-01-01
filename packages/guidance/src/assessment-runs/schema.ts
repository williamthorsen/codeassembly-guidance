/**
 * The assessment-run record: the one definition of its shape, which every subcommand of the `assessment-runs` helper
 * imports.
 */
import { z } from 'zod';

/** The version of the record's shape, which every record contains. */
export const RECORD_SCHEMA_VERSION = 1;

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;
const SECOND_PRECISION_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const GLOB_CHARACTERS = /[*?[\]{}]/;

/** A rulebook that a run read, with the version that it declares, or null when it declares none. */
export const RulebookVersionSchema = z.strictObject({
  slug: z.string().regex(KEBAB_CASE),
  version: z.string().min(1).nullable(),
});

export type RulebookVersion = z.infer<typeof RulebookVersionSchema>;

/** One assessment run, as the helper writes it to the store. */
export const AssessmentRunSchema = z
  .strictObject({
    schemaVersion: z.literal(RECORD_SCHEMA_VERSION),
    kind: z.string().regex(KEBAB_CASE, 'must be kebab-case'),
    repository: z.string().regex(REPOSITORY, 'must be `owner/name`'),
    scope: z.string().refine(isCleanScope, 'must be `.` or one repository-relative path, without a glob'),
    time: z.string().refine(isSecondPrecisionUtc, 'must be `YYYY-MM-DDTHH:MM:SSZ`'),
    commit: z
      .string()
      .regex(/^[0-9a-f]{40}$/, 'must be a full SHA')
      .optional(),
    target: z.string().min(1).optional(),
    rulebooks: z.array(RulebookVersionSchema),
    ticket: z.string().min(1),
    findings: z.string().min(1),
    outcome: z
      .strictObject({
        findings: z.number().int().nonnegative(),
        accepted: z.number().int().nonnegative().optional(),
      })
      .refine((outcome) => outcome.accepted === undefined || outcome.accepted <= outcome.findings, {
        error: 'accepted must not exceed findings',
        path: ['accepted'],
      }),
  })
  .refine((record) => record.commit !== undefined || record.target !== undefined, {
    error: 'a record needs a commit or a target',
    path: ['commit'],
  });

export type AssessmentRun = z.infer<typeof AssessmentRunSchema>;

/**
 * Converts an ISO 8601 instant that states its offset to UTC at second precision, or returns undefined for a value
 * without an offset or one that is not a date.
 */
export function normalizeTime(value: string): string | undefined {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// region | Helpers

/** True for `.` or a relative path without empty, `.`, or `..` segments, a trailing slash, or a glob character. */
function isCleanScope(scope: string): boolean {
  if (scope === '.') return true;
  if (scope === '' || scope.startsWith('/') || scope.includes('\\') || GLOB_CHARACTERS.test(scope)) return false;
  return scope.split('/').every((segment) => !['', '.', '..'].includes(segment));
}

/** True for a UTC timestamp at second precision that names a real instant. */
function isSecondPrecisionUtc(time: string): boolean {
  return SECOND_PRECISION_UTC.test(time) && normalizeTime(time) === time;
}

// endregion | Helpers

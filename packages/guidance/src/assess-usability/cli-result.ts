/** The JSON results of the usability helper's commands, and the forms in which `render` writes a report. */

import type { ReportCounts } from './model.ts';
import type { StageId } from './schema.ts';
import type { ValidationError } from './validate.ts';

/** The JSON result of a command. */
export type AssessUsabilityResult =
  | { ok: true; command: 'init'; out: string }
  | { ok: true; command: 'record'; appended: number; skipped: number; stage: StageId; counts: ReportCounts }
  | { ok: true; command: 'validate'; stage: StageId; counts: ReportCounts }
  | { ok: true; command: 'render'; out: string; form: Form; stage: StageId; bytes: number; replaced?: boolean }
  | {
      ok: false;
      error:
        | 'file-exists'
        | 'invalid-args'
        | 'unreadable-file'
        | 'invalid-json'
        | 'invalid-page'
        | 'invalid-records'
        | 'invalid-report'
        | 'unknown-form'
        | 'unknown-stage'
        | 'stage-not-reached';
      message: string;
      errors?: ValidationError[];
    };

/** What the helper writes to stdout, and its exit code. */
export interface CliOutput {
  stdout: string;
  exitCode: 0 | 1;
}

/** Returns a failure result. */
export function fail(
  error: Extract<AssessUsabilityResult, { ok: false }>['error'],
  message: string,
  errors?: ValidationError[],
): AssessUsabilityResult {
  return { ok: false, error, message, ...(errors !== undefined && { errors }) };
}

export type Form = (typeof FORMS)[number];

/**
 * The forms in which `render` writes a report: the detailed page for the developer, the client report, and the drawer
 * script that a prototype page loads.
 */
export const FORMS = ['detailed', 'client', 'drawer'] as const;

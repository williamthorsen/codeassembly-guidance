import { serializeReadout } from '@williamthorsen/readout';
import { z } from 'zod';

const checkSchema = z.object({ check: z.string(), evidence: z.string() });

const trialFailureSchema = z.object({
  /** The trial's 1-based number within its scenario. */
  trial: z.int().min(1),
  /** The trial's raw output directory, relative to the run's output directory. */
  dir: z.string(),
  endReason: z.enum(['completed', 'turn-limit', 'timeout', 'harness-error']),
  turns: z.int().min(0),
  failedChecks: z.array(checkSchema),
});

const scenarioResultSchema = z.object({
  name: z.string(),
  trials: z.int().min(1),
  passed: z.int().min(0),
  failures: z.array(trialFailureSchema),
});

/** The run report: what ran, against what, and each scenario's pass rate with its failing checks. */
export const reportSchema = z.object({
  schemaVersion: z.literal(1),
  set: z.string(),
  adapter: z.string(),
  harnessVersion: z.string().optional(),
  ref: z.string(),
  sha: z.string(),
  /** Each distinct model that the adapter reported across the run's trials. */
  models: z.array(z.string()),
  /** The run's total cost, summed over the trials whose cost the adapter reported. */
  costUsd: z.number().optional(),
  startedAt: z.iso.datetime({ offset: true }),
  scenarios: z.array(scenarioResultSchema),
});

export type Report = z.infer<typeof reportSchema>;
export type ScenarioResult = z.infer<typeof scenarioResultSchema>;
export type TrialFailure = z.infer<typeof trialFailureSchema>;

/** Reports a report file that does not match the schema. */
export class ReportError extends Error {
  override name = 'ReportError';
}

/** Parses and validates a report's JSON text, naming `source` in the error. */
export function parseReport(text: string, source: string): Report {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ReportError(`${source}: not JSON`);
  }
  const result = reportSchema.safeParse(raw);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `${source}: ${issue.path.join('.') || '(root)'}: ${issue.message}`,
  );
  throw new ReportError(problems.join('\n'));
}

/** Renders a report as one line per scenario naming its rate, then each failing trial's failed checks. */
export function renderReportText(report: Report): string {
  const lines = report.scenarios.flatMap((scenario) => [
    `${report.set}/${scenario.name}: ${scenario.passed}/${scenario.trials} passed`,
    ...scenario.failures.flatMap((failure) => [
      `  trial ${failure.trial} (${failure.dir}): ended with ${failure.endReason} after ${failure.turns} turns`,
      ...failure.failedChecks.map((check) => `    ✗ ${check.check}: ${check.evidence}`),
    ]),
  ]);
  const cost = report.costUsd === undefined ? '' : `, $${report.costUsd.toFixed(2)}`;
  const models = report.models.length > 0 ? report.models.join(', ') : 'model not reported';
  lines.push(`${report.set} at ${report.ref} (${report.sha.slice(0, 8)}) on ${report.adapter}: ${models}${cost}`);
  return `${lines.join('\n')}\n`;
}

/** Serializes a report as its JSON form, after validating it. */
export function serializeReport(report: Report): string {
  return `${serializeReadout({ data: reportSchema.parse(report), sensitive: [] })}\n`;
}

/**
 * Replaces each root in `text` with its label, longest root first, so that a report names no absolute path of the
 * machine that produced it.
 */
export function scrubPaths(text: string, roots: ReadonlyArray<readonly [root: string, label: string]>): string {
  const ordered = roots.filter(([root]) => root !== '').toSorted(([a], [b]) => b.length - a.length);
  let scrubbed = text;
  for (const [root, label] of ordered) scrubbed = scrubbed.replaceAll(root, () => label);
  return scrubbed;
}

import type { ScoredSeverity } from '../queue-schemas.ts';
import { updateRunRecord } from '../run-record.ts';
import type { ResolvedDisposition } from '../run-record-schemas.ts';
import { buildReviewedRun } from './build-reviewed-run.ts';

/** Writes `buildReviewedRun`'s run with a report section that confirms M01, rejects M02, and changes M03. */
export function buildReportedRun(): string {
  const runDir = buildReviewedRun();
  const severity: ScoredSeverity = { likelihood: 2, impact: 2, severity: 'medium', condition: null };
  const dispositions: ResolvedDisposition[] = [
    buildDisposition({ row: 'M01', disposition: 'confirmed', severity }),
    buildDisposition({ row: 'M02', disposition: 'rejected', severity: null }),
    buildDisposition({ row: 'M03', disposition: 'changed', severity }),
    buildDisposition({ row: 'U01', type: 'untraced-flow', disposition: 'confirmed', severity: null }),
  ];
  updateRunRecord(runDir, (current) => ({ ...current, report: { output: 'report.md', dispositions } }));
  return runDir;
}

// region | Helpers

/** Builds a resolved disposition of a finding row. */
function buildDisposition(overrides: Partial<ResolvedDisposition>): ResolvedDisposition {
  return {
    row: 'M01',
    type: 'finding',
    disposition: 'confirmed',
    severity: null,
    reason: 'Reviewed.',
    reviewer: 'Ada',
    acceptedRecommendation: null,
    ...overrides,
  };
}

// endregion | Helpers

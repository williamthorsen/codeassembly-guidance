import { buildFinding, buildLensReport, SUPPLEMENTARY_LENS } from './build-lens-report.ts';

/** An access-control flaw reported by the Top 10 lens and, at an overlapping range, by the supplementary lens. */
export const REPORTS = {
  supplementary: buildLensReport({
    lens: SUPPLEMENTARY_LENS,
    findings: [buildFinding({ id: 'F01', entry: 'S03', startLine: 11, endLine: 14, likelihood: 3, impact: 3 })],
  }),
  top10: buildLensReport({
    findings: [
      buildFinding({ id: 'F01', condition: 'when the victim is an admin', confidence: 'medium' }),
      buildFinding({ id: 'F02', entry: 'A05', file: 'app/db.ts', startLine: 3, endLine: null }),
    ],
    notTraced: [
      {
        file: 'app/queue.ts',
        line: 8,
        description: 'The job leaves the process.',
        findings: ['F01'],
        closableByRead: true,
        closingFiles: ['app/worker.ts'],
      },
    ],
  }),
};

import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { runCli } from '../cli.ts';
import type { Refutation } from '../input-schemas.ts';
import { updateRunRecord } from '../run-record.ts';
import type { Purpose, ScanResult } from '../schemas.ts';
import { buildContext } from './build-context.ts';
import { buildClosure, buildFinding, buildLensReport, SUPPLEMENTARY_LENS } from './build-lens-report.ts';
import { buildRun } from './build-run.ts';
import { BRIEF_FILE } from './library-content.ts';

/** The refutation of the three merged items that `buildReviewedRun` produces. */
export const REFUTATION: Refutation = {
  items: [
    {
      item: 'M01',
      verdict: 'upheld',
      argument: 'The session cookie lacks Secure.',
      fromMemory: false,
      likelihood: 2,
      impact: 2,
      condition: null,
    },
    {
      item: 'M02',
      verdict: 'disputed',
      argument: 'The query is parameterized | escaped.',
      fromMemory: true,
      likelihood: 1,
      impact: 2,
      condition: null,
    },
    {
      item: 'M03',
      verdict: 'upheld',
      argument: 'No owner check.',
      fromMemory: false,
      likelihood: 2,
      impact: 3,
      condition: 'when the victim is an admin',
    },
  ],
};

/**
 * Writes a run directory that has run `coverage` and `merge`, with a refutation unless one is passed as null, and
 * records `readingDepth` before the merge when one is passed. It merges to `M01` (`app/auth/session.ts`, supplementary
 * only), `M02` (`app/db.ts`, one severity), and `M03` (`app/server.ts`, joined, two severities), with one untraced
 * flow `U01`, a dismissed lead `semgrep-01`, an out-of-scope result `gitleaks-01`, `osv-scanner` not run, and
 * `scripts/build.ts` unread. With `closeFlow`, a closing report closes that flow instead, restating `top10/F01` and
 * leaving no untraced flow. With `earlier`, it records that run as the earlier run before the merge and passes each
 * `carry` value to `merge --carry`.
 */
export function buildReviewedRun(
  options: {
    purpose?: Purpose;
    readingDepth?: 'risk-based';
    refutation?: Refutation | null;
    closeFlow?: boolean;
    earlier?: { runDir: string; carry: readonly string[] };
  } = {},
): string {
  const runDir = buildRun({
    purpose: options.purpose ?? 'rehearsal',
    files: {
      'app/auth/session.ts': 'export {};\n',
      'app/db.ts': 'export {};\n',
      'app/server.ts': 'export {};\n',
      'scripts/build.ts': 'export {};\n',
    },
    reports: {
      supplementary: buildLensReport({
        lens: SUPPLEMENTARY_LENS,
        findings: [
          buildFinding({ id: 'F01', entry: 'S03', startLine: 11, endLine: 14, likelihood: 3, impact: 3 }),
          buildFinding({ id: 'F02', entry: 'S07', file: 'app/auth/session.ts', startLine: 4, endLine: null }),
        ],
        filesRead: ['app/auth/session.ts', 'app/server.ts'],
      }),
      top10: buildLensReport({
        findings: [
          buildFinding({ id: 'F01', condition: 'when the victim is an admin', confidence: 'medium' }),
          buildFinding({ id: 'F02', entry: 'A05', file: 'app/db.ts', startLine: 3, endLine: null, likelihood: 1 }),
        ],
        dismissedLeads: [{ id: 'semgrep-01', reason: 'The input is a constant.' }],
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
        filesRead: ['app/db.ts', 'app/server.ts'],
      }),
      ...(options.closeFlow === true && {
        'trace-top10': buildLensReport({
          closures: [
            buildClosure({
              flow: 'top10#1',
              outcome: 'The worker checks the owner.',
              findings: [{ finding: 'top10/F01', likelihood: 1, impact: 3, condition: null }],
            }),
          ],
        }),
      }),
    },
    results: {
      gitleaks: [buildResult('gitleaks-01', 'gitleaks', 'out-of-scope')],
      semgrep: [buildResult('semgrep-01', 'semgrep', 'lead')],
    },
  });
  updateRunRecord(runDir, (record) => ({
    ...record,
    baseline: { tools: [...(record.baseline?.tools ?? []), OSV_NOT_RUN] },
  }));
  const context = buildContext('/nowhere');
  runCli(['coverage', '--run-dir', runDir], context);
  if (options.readingDepth !== undefined) {
    const depth = ['--depth', options.readingDepth, '--reason', 'Out of time.', '--reviewer', 'Ada'];
    runCli(['reading-depth', '--run-dir', runDir, ...depth], context);
  }
  if (options.earlier !== undefined) {
    const earlierFlags = ['--earlier', options.earlier.runDir, '--brief', BRIEF_FILE];
    const recorded = runCli(['earlier-run', '--run-dir', runDir, ...earlierFlags], context);
    if (!recorded.ok) throw new Error(`earlier-run failed: ${recorded.message}`);
  }
  const carry = (options.earlier?.carry ?? []).flatMap((value) => ['--carry', value]);
  runCli(
    ['merge', '--brief', BRIEF_FILE, '--run-dir', runDir, '--join', 'top10/F01,supplementary/F01', ...carry],
    context,
  );
  if (options.refutation !== null) {
    writeFileSync(path.join(runDir, 'refutation.json'), JSON.stringify(options.refutation ?? REFUTATION));
  }
  return runDir;
}

// region | Helpers

/** The baseline row of a dependency audit that did not run. */
const OSV_NOT_RUN = {
  name: 'osv-scanner',
  version: null,
  route: null,
  commands: [],
  status: 'not-run' as const,
  reason: 'The scope has no lockfile.',
  detail: null,
  counts: { results: 0 },
  output: null,
};

/** Builds a saved result of one tool with a disposition. */
function buildResult(id: string, tool: string, disposition: ScanResult['disposition']): ScanResult {
  return {
    id,
    tool,
    rule: 'rule',
    file: 'app/server.ts',
    startLine: 1,
    endLine: 1,
    commit: null,
    reference: null,
    severity: null,
    detail: null,
    disposition,
    reason: disposition === 'lead' ? null : 'outside the scope',
  };
}

// endregion | Helpers

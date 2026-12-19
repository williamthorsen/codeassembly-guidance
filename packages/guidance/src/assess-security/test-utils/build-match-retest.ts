import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { buildContext } from './build-context.ts';
import { buildFinding, buildLensReport } from './build-lens-report.ts';
import { buildRecordChain } from './build-record-chain.ts';
import { buildFollowUp, buildObservation, buildRuling } from './build-records.ts';
import { buildRun } from './build-run.ts';
import { BRIEF_FILE } from './library-content.ts';

/** The files of the retest's export: `app/gone.ts`, where M03's flaw was, is no longer exported. */
export const MATCH_FILES = { 'app/db.ts': 'export {};\n', 'app/server.ts': 'export {};\n' };

/**
 * Builds a chain of two sealed runs and a retest that follows them, merged into M05 at `app/db.ts:3` and M06 at
 * `app/server.ts:10`. The chain's findings at the retest are M01 `fixed` (server.ts:10), M02 `not-retested` (db.ts:3), M03
 * `not-retested` (gone.ts:1, outside the export), and M04 a duplicate of M02. Returns the retest's run directory.
 */
export function buildMatchRetest(): string {
  const [, predecessor] = buildRecordChain(makeScratchDir('security-chain-'), [
    {
      records: [
        buildObservation({ observation: 'O01', file: 'app/server.ts', startLine: 10, endLine: 12 }),
        buildObservation({ observation: 'O02', file: 'app/db.ts', startLine: 3, endLine: null }),
        buildObservation({ observation: 'O03', file: 'app/gone.ts', startLine: 1, endLine: null }),
        buildObservation({ observation: 'O04', file: 'app/db.ts', startLine: 3, endLine: null }),
        ...['O01', 'O02', 'O03', 'O04'].map((observation) => buildRuling({ observation })),
      ],
      minted: [
        { finding: 'M01', observation: 'O01' },
        { finding: 'M02', observation: 'O02' },
        { finding: 'M03', observation: 'O03' },
        { finding: 'M04', observation: 'O04' },
      ],
    },
    {
      records: [
        buildObservation({ observation: 'O05', file: 'app/server.ts', startLine: 10, endLine: 12 }),
        buildRuling({ observation: 'O05', ruling: { decision: 'rejected' } }),
        buildFollowUp({ finding: 'M01', outcome: 'fixed', observation: 'O05' }),
        buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
        buildFollowUp({ finding: 'M03', outcome: 'not-retested', observation: null }),
        buildFollowUp({ finding: 'M04', outcome: 'duplicate-of', observation: null, duplicateOf: 'M02' }),
      ],
      minted: [],
    },
  ]);
  if (predecessor === undefined) throw new Error('the chain fixture has no second run');
  const runDir = buildRun({
    files: MATCH_FILES,
    predecessor,
    reports: {
      top10: buildLensReport({
        filesRead: Object.keys(MATCH_FILES),
        findings: [
          buildFinding({ id: 'F01' }),
          buildFinding({ id: 'F02', entry: 'A05', file: 'app/db.ts', startLine: 3, endLine: null, impact: 2 }),
        ],
      }),
    },
  });
  const merged = runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));
  if (!merged.ok) throw new Error(`the retest fixture did not merge: ${merged.message}`);
  return runDir;
}

import { rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readChain, readChainStatus } from '../chain-status.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import type { ScoredSeverity } from '../schemas.ts';
import { buildRecordChain, buildRunId, writeRecords } from '../test-utils/build-record-chain.ts';
import { buildFollowUp, buildObservation, buildRuling } from '../test-utils/build-records.ts';

const HIGH = { likelihood: 2, impact: 3, severity: 'high', condition: null } as const satisfies ScoredSeverity;
const LOW = { likelihood: 1, impact: 1, severity: 'low', condition: null } as const satisfies ScoredSeverity;
const CRITICAL = { likelihood: 3, impact: 3, severity: 'critical', condition: null } as const satisfies ScoredSeverity;
const MEDIUM = { likelihood: 2, impact: 2, severity: 'medium', condition: null } as const satisfies ScoredSeverity;

/**
 * Three runs: The first review mints M01 and M02. The first retest finds M01 fixed and M02 open at a higher severity,
 * and mints M03. The second retest, unsealed, finds M01 open again, cannot retest M02, finds M03 a duplicate of M02,
 * and confirms a new observation.
 */
function buildThreeRunChain(root: string): string[] {
  return buildRecordChain(root, [
    {
      records: [
        buildObservation({ observation: 'O01' }),
        buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
        buildObservation({ observation: 'O03', file: 'src/log.ts' }),
        buildRuling({ observation: 'O01' }),
        buildRuling({ observation: 'O02', ruling: { decision: 'confirmed', ...withoutSeverity(LOW) } }),
        buildRuling({ observation: 'O03', ruling: { decision: 'rejected' } }),
      ],
      minted: [
        { finding: 'M01', observation: 'O01' },
        { finding: 'M02', observation: 'O02' },
      ],
    },
    {
      records: [
        buildObservation({ observation: 'O01', sources: [], carriedFrom: 'M01' }),
        buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
        buildObservation({ observation: 'O03', file: 'src/session.ts' }),
        buildRuling({ observation: 'O01', ruling: { decision: 'rejected' } }),
        buildRuling({ observation: 'O02', ruling: { decision: 'confirmed', ...withoutSeverity(CRITICAL) } }),
        buildRuling({ observation: 'O03', ruling: { decision: 'confirmed', ...withoutSeverity(MEDIUM) } }),
        buildFollowUp({ finding: 'M01', outcome: 'fixed', observation: 'O01' }),
        buildFollowUp({ finding: 'M02', outcome: 'open', observation: 'O02' }),
      ],
      minted: [{ finding: 'M03', observation: 'O03' }],
    },
    {
      records: [
        buildObservation({ observation: 'O04' }),
        buildObservation({ observation: 'O05', file: 'src/upload.ts' }),
        buildRuling({ observation: 'O04', ruling: { decision: 'confirmed', ...withoutSeverity(MEDIUM) } }),
        buildRuling({ observation: 'O05' }),
        buildFollowUp({ finding: 'M01', outcome: 'open', observation: 'O04' }),
        buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null, reason: 'Out of scope.' }),
        buildFollowUp({ finding: 'M03', outcome: 'duplicate-of', observation: null, duplicateOf: 'M02' }),
      ],
    },
  ]);
}

describe('readChainStatus', () => {
  it('derives each status, severity, earlier severity, and regression across three runs', () => {
    const runDirs = buildThreeRunChain(makeScratchDir('security-chain-'));

    const status = readChainStatus(runDirs[2] ?? '');

    expect(status).toEqual({
      runId: buildRunId(3),
      sealed: false,
      findings: [
        {
          finding: 'M01',
          status: 'open',
          severity: MEDIUM,
          earlierSeverity: null,
          regressed: true,
          duplicateOf: null,
          originRun: buildRunId(1),
          originCommit: 'a'.repeat(40),
          observation: { runId: buildRunId(3), observation: 'O04' },
          draft: true,
        },
        {
          finding: 'M02',
          status: 'not-retested',
          severity: CRITICAL,
          earlierSeverity: CRITICAL,
          regressed: false,
          duplicateOf: null,
          originRun: buildRunId(1),
          originCommit: 'a'.repeat(40),
          observation: { runId: buildRunId(2), observation: 'O02' },
          draft: true,
        },
        expect.objectContaining({
          finding: 'M03',
          status: 'duplicate-of',
          severity: null,
          earlierSeverity: MEDIUM,
          duplicateOf: 'M02',
          originRun: buildRunId(2),
        }),
        expect.objectContaining({
          finding: 'M05',
          status: 'open',
          severity: HIGH,
          earlierSeverity: null,
          originRun: buildRunId(3),
          observation: { runId: buildRunId(3), observation: 'O05' },
          draft: true,
        }),
      ],
    });
  });

  it('reports the state at the end of a sealed run, without drafts', () => {
    const runDirs = buildThreeRunChain(makeScratchDir('security-chain-'));

    const status = readChainStatus(runDirs[1] ?? '');

    expect(status.sealed).toBe(true);
    expect(
      status.findings.map(({ finding, status, severity, earlierSeverity, draft }) => ({
        finding,
        status,
        severity: severity?.severity ?? null,
        earlierSeverity: earlierSeverity?.severity ?? null,
        draft,
      })),
    ).toEqual([
      { finding: 'M01', status: 'fixed', severity: null, earlierSeverity: 'high', draft: false },
      { finding: 'M02', status: 'open', severity: 'critical', earlierSeverity: 'low', draft: false },
      { finding: 'M03', status: 'open', severity: 'medium', earlierSeverity: null, draft: false },
    ]);
  });

  it('counts a regression across a run that did not retest the finding', () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      { records: [buildObservation(), buildRuling()], minted: [{ finding: 'M01', observation: 'O01' }] },
      {
        records: [
          buildObservation(),
          buildRuling({ ruling: { decision: 'rejected' } }),
          buildFollowUp({ outcome: 'fixed' }),
        ],
        minted: [],
      },
      { records: [buildFollowUp({ outcome: 'not-retested', observation: null })], minted: [] },
      { records: [buildObservation(), buildRuling(), buildFollowUp()] },
    ]);

    expect(readChainStatus(runDirs[3] ?? '').findings).toEqual([
      expect.objectContaining({ finding: 'M01', status: 'open', regressed: true }),
    ]);
  });

  it('gives a new finding the number of its observation', () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      { records: [buildObservation(), buildRuling()], minted: [{ finding: 'M07', observation: 'O01' }] },
      {
        records: [
          buildObservation({ observation: 'O08', sources: [], carriedFrom: 'M07' }),
          buildObservation({ observation: 'O10' }),
          buildRuling({ observation: 'O08', ruling: { decision: 'rejected' } }),
          buildRuling({ observation: 'O10' }),
          buildFollowUp({ finding: 'M07', outcome: 'fixed', observation: 'O08' }),
        ],
      },
    ]);

    expect(readChainStatus(runDirs[1] ?? '').findings.map(({ finding }) => finding)).toEqual(['M07', 'M10']);
  });

  it('refuses an observation whose number already names a finding of the chain', () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      { records: [buildObservation(), buildRuling()], minted: [{ finding: 'M01', observation: 'O01' }] },
      { records: [buildObservation(), buildRuling(), buildFollowUp({ outcome: 'not-retested', observation: null })] },
    ]);

    expect(() => readChainStatus(runDirs[1] ?? '')).toThrow(
      expect.objectContaining({ code: 'invalid-records', message: expect.stringContaining('O01 (M01)') }),
    );
  });

  it('uses the ruling and follow-up in force when a later draft supersedes one', () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      { records: [buildObservation(), buildRuling()], minted: [{ finding: 'M01', observation: 'O01' }] },
      {
        records: [
          buildObservation(),
          buildRuling(),
          buildFollowUp(),
          buildRuling({ ruling: { decision: 'rejected' }, supersedes: 'r-3' }),
          buildFollowUp({ outcome: 'fixed', supersedes: 'r-4' }),
        ],
      },
    ]);

    expect(readChainStatus(runDirs[1] ?? '').findings).toEqual([
      expect.objectContaining({ finding: 'M01', status: 'fixed', severity: null, draft: true }),
    ]);
  });
});

describe('readChain', () => {
  it('refuses a run without records', () => {
    expect(() => readChain(makeScratchDir('security-chain-'))).toThrow(
      expect.objectContaining({ code: 'missing-records' }),
    );
  });

  it('refuses a predecessor whose run ID differs from the one that its successor names', () => {
    const runDirs = buildThreeRunChain(makeScratchDir('security-chain-'));
    const [manifest, ...rest] = readRunRecords(runDirs[0] ?? '');
    writeRecords(runDirs[0] ?? '', [{ ...manifest, runId: buildRunId(9) }, ...rest]);

    expect(() => readChain(runDirs[1] ?? '')).toThrow(expect.objectContaining({ code: 'predecessor-mismatch' }));
  });

  it('refuses a predecessor that is not sealed, and one that no longer exists', () => {
    const runDirs = buildThreeRunChain(makeScratchDir('security-chain-'));
    const records = readRunRecords(runDirs[1] ?? '');
    writeRecords(runDirs[1] ?? '', records.slice(0, -1));

    expect(() => readChain(runDirs[2] ?? '')).toThrow(expect.objectContaining({ code: 'unsealed-predecessor' }));

    rmSync(path.join(runDirs[0] ?? '', RECORDS_FILE));
    expect(() => readChain(runDirs[1] ?? '')).toThrow(expect.objectContaining({ code: 'missing-records' }));
  });

  it('refuses a records file whose line is not a record', () => {
    const runDir = makeScratchDir('security-chain-');
    writeRecords(runDir, [{ id: 'r-1', type: 'run' }]);

    expect(() => readChain(runDir)).toThrow(expect.objectContaining({ code: 'invalid-records' }));
  });
});

// region | Helpers

/** Returns a severity's likelihood, impact, and condition, as a ruling states them. */
function withoutSeverity({ likelihood, impact, condition }: ScoredSeverity) {
  return { likelihood, impact, condition };
}

// endregion | Helpers

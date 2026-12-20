import { rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readChain, readChainStatus } from '../chain-status.ts';
import type { ScoredSeverity } from '../queue-schemas.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import { buildRecordChain, buildRunId, type RunSpec, writeRecords } from '../test-utils/build-record-chain.ts';
import {
  buildAcceptance,
  buildFindingText,
  buildFollowUp,
  buildObservation,
  buildRuling,
} from '../test-utils/build-records.ts';

const HIGH = { likelihood: 2, impact: 3, severity: 'high', condition: null } as const satisfies ScoredSeverity;
const LOW = { likelihood: 1, impact: 1, severity: 'low', condition: null } as const satisfies ScoredSeverity;
const CRITICAL = { likelihood: 3, impact: 3, severity: 'critical', condition: null } as const satisfies ScoredSeverity;
const MEDIUM = { likelihood: 2, impact: 2, severity: 'medium', condition: null } as const satisfies ScoredSeverity;

/** A first review that mints M01 at `high`. */
const FIRST_REVIEW: RunSpec = {
  records: [buildObservation(), buildRuling()],
  minted: [{ finding: 'M01', observation: 'O01' }],
};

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
          acceptance: null,
          text: null,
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
          acceptance: null,
          text: null,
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

describe('readChainStatus, with an acceptance', () => {
  const HELD = {
    state: 'held',
    severity: 'high',
    decidedBy: 'Client CISO',
    decidedOn: '2026-12-01',
    runId: buildRunId(2),
    record: 'r-5',
    draft: false,
  };

  /** Reads M01's state at the head of a chain whose first retest records an acceptance of M01 at `high`. */
  function readAcceptedFinding(...laterRuns: RunSpec[]) {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      FIRST_REVIEW,
      buildRetest({}, buildAcceptance()),
      ...laterRuns,
    ]);
    return readChainStatus(runDirs.at(-1) ?? '').findings[0];
  }

  it('holds an acceptance across retests while the severity is the one accepted', () => {
    expect(readAcceptedFinding()).toMatchObject({ status: 'open', acceptance: HELD });
    expect(readAcceptedFinding(buildRetest(), buildRetest())).toMatchObject({ status: 'open', acceptance: HELD });
  });

  it('keeps an acceptance on a finding that a run did not retest', () => {
    const unretested = { records: [buildFollowUp({ outcome: 'not-retested', observation: null })], minted: [] };

    expect(readAcceptedFinding(unretested)).toMatchObject({ status: 'not-retested', acceptance: HELD });
  });

  it('reports an acceptance as stale while the severity differs, and as held once it returns', () => {
    const atMedium = buildRetest({ ruling: { decision: 'confirmed', ...withoutSeverity(MEDIUM) } });

    expect(readAcceptedFinding(atMedium)).toMatchObject({ acceptance: { ...HELD, state: 'stale' } });
    expect(readAcceptedFinding(atMedium, buildRetest())).toMatchObject({ acceptance: HELD });
  });

  it('ends an acceptance when the finding is fixed, without restoring it on a regression', () => {
    const fixed: RunSpec = {
      records: [
        buildObservation({ sources: [], carriedFrom: 'M01' }),
        buildRuling({ ruling: { decision: 'rejected' } }),
        buildFollowUp({ outcome: 'fixed' }),
      ],
      minted: [],
    };

    expect(readAcceptedFinding(fixed)).toMatchObject({ status: 'fixed', acceptance: null });
    expect(readAcceptedFinding(fixed, buildRetest())).toMatchObject({
      status: 'open',
      regressed: true,
      acceptance: null,
    });
  });

  it('ends an acceptance in the run that records it and finds the finding fixed', () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      FIRST_REVIEW,
      {
        records: [
          buildObservation({ sources: [], carriedFrom: 'M01' }),
          buildRuling({ ruling: { decision: 'rejected' } }),
          buildFollowUp({ outcome: 'fixed' }),
          buildAcceptance(),
        ],
        minted: [],
      },
    ]);

    expect(readChainStatus(runDirs[1] ?? '').findings[0]).toMatchObject({ status: 'fixed', acceptance: null });
  });

  it('removes an acceptance that a later run withdraws', () => {
    const withdrawn = buildRetest({}, buildAcceptance({ decision: 'withdrawn', severity: null }));

    expect(readAcceptedFinding(withdrawn)).toMatchObject({ status: 'open', acceptance: null });
  });

  it("replaces an earlier run's acceptance with a later run's", () => {
    const reaccepted = buildRetest(
      { ruling: { decision: 'confirmed', ...withoutSeverity(MEDIUM) } },
      buildAcceptance({ severity: 'medium', decidedOn: '2027-01-15' }),
    );

    expect(readAcceptedFinding(reaccepted)).toMatchObject({
      acceptance: { ...HELD, severity: 'medium', decidedOn: '2027-01-15', runId: buildRunId(3) },
    });
  });

  it('uses the acceptance in force when a later draft supersedes one, and marks it as a draft', () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      FIRST_REVIEW,
      { records: [buildAcceptance(), buildAcceptance({ severity: 'low', supersedes: 'r-2' })] },
    ]);

    expect(readChainStatus(runDirs[1] ?? '').findings[0]).toMatchObject({
      draft: false,
      acceptance: { state: 'stale', severity: 'low', record: 'r-3', draft: true },
    });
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

describe('finding texts', () => {
  it('keeps the text in force through a run that did not retest the finding and one that found it fixed', () => {
    const carried = buildObservation({ observation: 'O01', sources: [], carriedFrom: 'M01' });
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      { ...FIRST_REVIEW, records: [...FIRST_REVIEW.records, buildFindingText({ title: 'First wording' })] },
      { records: [buildFollowUp({ outcome: 'not-retested', observation: null })], minted: [] },
      {
        records: [carried, buildRuling(), buildFindingText({ title: 'Reworded' }), buildFollowUp()],
        minted: [],
      },
      { records: [carried, buildRuling({ ruling: { decision: 'rejected' } }), buildFollowUp({ outcome: 'fixed' })] },
    ]);

    const [first, second, third, fourth] = runDirs.map((runDir) => readChainStatus(runDir).findings[0]?.text);

    expect(first).toMatchObject({ title: 'First wording', runId: buildRunId(1), record: 'r-4', draft: false });
    expect(second).toEqual(first);
    expect(third).toMatchObject({ title: 'Reworded', runId: buildRunId(3), record: 'r-4', draft: false });
    expect(fourth).toEqual(third);
  });

  it('reports the locations and the weakness that the client was given, and omits them from a text without them', () => {
    const locations = [
      { file: 'src/db.ts', startLine: 12, endLine: 14 },
      { file: 'src/search.ts', startLine: 3, endLine: null },
    ];
    const weakness = { cwe: 'CWE-89', name: 'SQL Injection' };
    const [approved] = buildRecordChain(makeScratchDir('security-chain-'), [
      { ...FIRST_REVIEW, records: [...FIRST_REVIEW.records, buildFindingText({ locations, weakness })] },
    ]);
    const [plain] = buildRecordChain(makeScratchDir('security-chain-'), [
      { ...FIRST_REVIEW, records: [...FIRST_REVIEW.records, buildFindingText()] },
    ]);

    expect(readChainStatus(approved ?? '').findings[0]?.text).toMatchObject({ locations, weakness });
    const text = readChainStatus(plain ?? '').findings[0]?.text;
    expect(text).not.toHaveProperty('locations');
    expect(text).not.toHaveProperty('weakness');
  });

  it('marks a text on an unsealed head as a draft, and reports none for a chain without texts', () => {
    const [draft] = buildRecordChain(makeScratchDir('security-chain-'), [
      { records: [...FIRST_REVIEW.records, buildFindingText()] },
    ]);
    const [untexted] = buildRecordChain(makeScratchDir('security-chain-'), [FIRST_REVIEW]);

    expect(readChainStatus(draft ?? '').findings[0]?.text).toMatchObject({ draft: true });
    expect(readChainStatus(untexted ?? '').findings[0]?.text).toBeNull();
  });
});

// region | Helpers

/** Builds a sealed retest that finds M01 open, at `high` unless `ruling` states otherwise, followed by `extra`. */
function buildRetest(ruling: Parameters<typeof buildRuling>[0] = {}, ...extra: RunSpec['records']): RunSpec {
  return {
    records: [buildObservation({ sources: [], carriedFrom: 'M01' }), buildRuling(ruling), buildFollowUp(), ...extra],
    minted: [],
  };
}

/** Returns a severity's likelihood, impact, and condition, as a ruling states them. */
function withoutSeverity({ likelihood, impact, condition }: ScoredSeverity) {
  return { likelihood, impact, condition };
}

// endregion | Helpers

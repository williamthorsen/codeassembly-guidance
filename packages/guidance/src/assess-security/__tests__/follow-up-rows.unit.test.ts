import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { foldChain, readChain } from '../chain-status.ts';
import { findOriginEvidence } from '../follow-up-rows.ts';
import { buildRecordChain } from '../test-utils/build-record-chain.ts';
import { buildFindingText, buildFollowUp, buildObservation, buildRuling } from '../test-utils/build-records.ts';

const APPROVED = [
  { file: 'app/search.ts', startLine: 4, endLine: 9 },
  { file: 'app/export.ts', startLine: 12, endLine: null },
];

describe('findOriginEvidence', () => {
  it("gives a finding the locations of its origin run's text after a later run records a text of its own", () => {
    const runDirs = buildRecordChain(makeScratchDir('security-chain-'), [
      {
        records: [buildObservation(), buildRuling(), buildFindingText({ locations: APPROVED })],
        minted: [{ finding: 'M01', observation: 'O01' }],
      },
      {
        records: [
          buildObservation({ observation: 'O02', file: 'app/search.ts', startLine: 40, endLine: 44 }),
          buildRuling({ observation: 'O02' }),
          buildFindingText({ observation: 'O02' }),
          buildFollowUp({ outcome: 'open', observation: 'O02' }),
        ],
      },
    ]);
    const chain = readChain(runDirs[1] ?? '');
    const [status] = foldChain(chain);
    if (status === undefined) throw new Error('the chain does not fold to a finding');

    const { evidence, text } = findOriginEvidence(status, chain);

    expect(status.text?.runId).not.toBe(status.originRun);
    expect(text?.observation).toBe('O01');
    expect(evidence).toMatchObject({
      file: 'app/search.ts',
      startLine: 4,
      endLine: 9,
      locations: APPROVED.map((position) => ({ ...position, sources: [] })),
    });
  });
});

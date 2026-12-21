import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readChain, readChainStatus } from '../chain-status.ts';
import { appendRecord } from '../records.ts';
import { listSealGaps, sealRun } from '../records-seal.ts';
import {
  buildFindingText,
  buildFollowUp,
  buildObservation,
  buildRuling,
  buildRunInput,
} from '../test-utils/build-records.ts';
import { buildRetest, buildSealedReview } from '../test-utils/build-sealed-review.ts';

const NOW = new Date('2026-12-19T10:00:00.000Z');

/** The seal's options in a run begun before finding texts. */
const NO_TEXTS = { requireTexts: false };

describe('listSealGaps', () => {
  it('lists nothing for a run that can be sealed', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    for (const input of [
      buildObservation(),
      buildRuling(),
      buildFollowUp(),
      buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
    ]) {
      appendRecord(retest, input, NOW);
    }

    expect(listSealGaps(readChain(retest), NO_TEXTS)).toEqual({
      unruled: [],
      contradicting: [],
      missing: [],
      untexted: [],
    });
  });

  it('lists each unruled observation, contradicting follow-up, and missing follow-up', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    for (const input of [
      buildObservation(),
      buildObservation({ observation: 'O02' }),
      buildRuling(),
      buildFollowUp(),
      buildRuling({ ruling: { decision: 'rejected' }, supersedes: 'r-4' }),
    ]) {
      appendRecord(retest, input, NOW);
    }

    expect(listSealGaps(readChain(retest), NO_TEXTS)).toEqual({
      unruled: ['O02'],
      contradicting: ['M01'],
      missing: ['M02'],
      untexted: [],
    });
  });
});

describe('finding texts before the seal', () => {
  const TEXTS = { requireTexts: true };

  it('lists each minted or open-cited observation without a text, and seals once each has one', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    for (const input of [
      buildObservation({ observation: 'O01', sources: [], carriedFrom: 'M01' }),
      buildObservation({ observation: 'O03', file: 'src/other.ts' }),
      buildObservation({ observation: 'O04', file: 'src/new.ts' }),
      buildObservation({ observation: 'O05', file: 'src/new.ts' }),
      buildRuling({ observation: 'O01' }),
      buildRuling({ observation: 'O03', ruling: { decision: 'rejected' } }),
      buildRuling({ observation: 'O04' }),
      buildRuling({ observation: 'O05', ruling: { decision: 'consolidated', into: ['O04'] } }),
      buildFollowUp({ observation: 'O01' }),
      buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
      buildFindingText({ observation: 'O04' }),
    ]) {
      appendRecord(retest, input, NOW);
    }

    expect(listSealGaps(readChain(retest), TEXTS).untexted).toEqual(['O01']);
    expect(listSealGaps(readChain(retest), NO_TEXTS).untexted).toEqual([]);
    expect(() => sealRun(retest, NOW, TEXTS)).toThrow(
      expect.objectContaining({ code: 'missing-finding-texts', details: { observations: ['O01'] } }),
    );

    appendRecord(retest, buildFindingText({ observation: 'O01' }), NOW);

    expect(sealRun(retest, NOW, TEXTS).minted.map(({ finding }) => finding)).toEqual(['M04']);
  });
});

describe('sealRun', () => {
  it('mints a finding for each confirmed observation that no follow-up cites, under its number', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    for (const input of [
      buildObservation({ observation: 'O01', sources: [], carriedFrom: 'M01' }),
      buildObservation({ observation: 'O03', file: 'src/other.ts' }),
      buildObservation({ observation: 'O04', file: 'src/new.ts' }),
      buildRuling({ observation: 'O01' }),
      buildRuling({ observation: 'O03', ruling: { decision: 'rejected' } }),
      buildRuling({ observation: 'O04' }),
      buildFollowUp({ observation: 'O01' }),
      buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
    ]) {
      appendRecord(retest, input, NOW);
    }

    const seal = sealRun(retest, NOW, NO_TEXTS);

    expect(seal.minted).toEqual([
      { finding: 'M04', observation: 'O04', evidence: expect.objectContaining({ file: 'src/new.ts' }) },
    ]);
    expect(readChainStatus(retest)).toMatchObject({ sealed: true });
    expect(readChainStatus(retest).findings.map(({ finding, status }) => [finding, status])).toEqual([
      ['M01', 'open'],
      ['M02', 'not-retested'],
      ['M04', 'open'],
    ]);
  });

  it('refuses an observation without a ruling, naming it', () => {
    const runDir = makeScratchDir('security-records-');
    appendRecord(runDir, buildRunInput(), NOW);
    appendRecord(runDir, buildObservation(), NOW);

    expect(() => sealRun(runDir, NOW, NO_TEXTS)).toThrow(
      expect.objectContaining({ code: 'missing-rulings', details: { observations: ['O01'] } }),
    );
  });

  it('refuses a follow-up whose ruling was superseded into a contradiction', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    for (const input of [
      buildObservation(),
      buildRuling(),
      buildFollowUp(),
      buildRuling({ ruling: { decision: 'rejected' }, supersedes: 'r-3' }),
      buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
    ]) {
      appendRecord(retest, input, NOW);
    }

    expect(() => sealRun(retest, NOW, NO_TEXTS)).toThrow(
      expect.objectContaining({ code: 'contradicting-follow-ups', details: { findings: ['M01'] } }),
    );
  });

  it('refuses while an unresolved finding of the chain lacks a follow-up, naming it', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    appendRecord(retest, buildFollowUp({ outcome: 'not-retested', observation: null }), NOW);

    expect(() => sealRun(retest, NOW, NO_TEXTS)).toThrow(
      expect.objectContaining({ code: 'missing-follow-ups', details: { findings: ['M02'] } }),
    );
  });

  it('refuses every append and a second seal once the run is sealed', () => {
    const runDir = buildSealedReview(makeScratchDir('security-records-'));

    expect(() => appendRecord(runDir, buildObservation({ observation: 'O09' }), NOW)).toThrow(
      expect.objectContaining({ code: 'sealed-run' }),
    );
    expect(() => sealRun(runDir, NOW, NO_TEXTS)).toThrow(expect.objectContaining({ code: 'sealed-run' }));
  });
});

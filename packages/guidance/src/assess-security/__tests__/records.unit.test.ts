import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readChain, readChainStatus } from '../chain-status.ts';
import { appendRecord, appendRecords, RECORDS_LOCK_FILE, SUCCESSOR_FILE } from '../records.ts';
import { indexRun, readRunRecords } from '../records-file.ts';
import type { RecordInput } from '../records-schemas.ts';
import { listSealGaps, sealRun } from '../records-seal.ts';
import { buildMatchRetest } from '../test-utils/build-match-retest.ts';
import {
  buildAcceptance,
  buildChallenge,
  buildFindingText,
  buildFollowUp,
  buildMatch,
  buildObservation,
  buildRuling,
  buildRunInput,
} from '../test-utils/build-records.ts';

const NOW = new Date('2026-12-19T10:00:00.000Z');

/** The seal's options in a run begun before finding texts. */
const NO_TEXTS = { requireTexts: false };

describe('appendRecord', () => {
  it('assigns sequential IDs and the time, and starts every run with its run record', () => {
    const runDir = path.join(makeScratchDir('security-records-'), 'run');

    const run = appendRecord(runDir, buildRunInput(), NOW);
    const observation = appendRecord(runDir, buildObservation(), NOW);

    expect(run).toMatchObject({ id: 'r-1', at: NOW.toISOString(), type: 'run', predecessor: null });
    expect(observation).toMatchObject({ id: 'r-2', type: 'observation' });
    expect(readRunRecords(runDir)).toEqual([run, observation]);
  });

  it.each<[string, RecordInput[], string]>([
    ['a first record that is not the run record', [buildObservation()], 'the first record of a run'],
    ['a second run record', [buildRunInput(), buildRunInput()], 'already has its run record'],
    ['an observation ID used twice', [buildRunInput(), buildObservation(), buildObservation()], 'already has'],
    ['an advisory record on an unknown observation', [buildRunInput(), buildChallenge()], 'does not contain'],
    ['a ruling on an unknown observation', [buildRunInput(), buildRuling()], 'does not contain'],
    [
      'a second ruling that does not supersede the first',
      [buildRunInput(), buildObservation(), buildRuling(), buildRuling()],
      'already has r-3',
    ],
    [
      'a supersession of a record of another type',
      [buildRunInput(), buildObservation(), buildRuling(), buildRuling({ supersedes: 'r-2' })],
      'is not a observation-ruling in force',
    ],
    [
      'a supersession of a record that is already superseded',
      [
        buildRunInput(),
        buildObservation(),
        buildRuling(),
        buildRuling({ supersedes: 'r-3' }),
        buildRuling({ supersedes: 'r-3' }),
      ],
      'is not a observation-ruling in force',
    ],
    [
      'a supersession of a ruling on another observation',
      [
        buildRunInput(),
        buildObservation(),
        buildObservation({ observation: 'O02' }),
        buildRuling(),
        buildRuling({ observation: 'O02', supersedes: 'r-4' }),
      ],
      'does not concern O02',
    ],
    ['a follow-up of a finding outside the chain', [buildRunInput(), buildObservation(), buildFollowUp()], 'M01'],
    [
      'an observation carried from a finding outside the chain',
      [buildRunInput(), buildObservation({ sources: [], carriedFrom: 'M01' })],
      'does not contain finding M01',
    ],
  ])('refuses %s', (_label, inputs, message) => {
    const runDir = makeScratchDir('security-records-');
    const last = inputs.length - 1;
    for (const input of inputs.slice(0, last)) appendRecord(runDir, input, NOW);
    const before = readFileSyncOrEmpty(runDir);

    expect(() => appendRecord(runDir, inputs[last] ?? buildRunInput(), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining(message) }),
    );
    expect(readFileSyncOrEmpty(runDir)).toBe(before);
  });

  it('keeps both versions of a superseded ruling and folds the later one', () => {
    const runDir = makeScratchDir('security-records-');
    for (const input of [buildRunInput(), buildObservation(), buildRuling()]) appendRecord(runDir, input, NOW);

    appendRecord(runDir, buildRuling({ ruling: { decision: 'rejected' }, supersedes: 'r-3' }), NOW);

    expect(readRunRecords(runDir).map((record) => record.type)).toEqual([
      'run',
      'observation',
      'observation-ruling',
      'observation-ruling',
    ]);
    expect(readChainStatus(runDir).findings).toEqual([]);
  });

  it('refuses a held lock', () => {
    const runDir = makeScratchDir('security-records-');
    writeFileSync(path.join(runDir, RECORDS_LOCK_FILE), '1\n');

    expect(() => appendRecord(runDir, buildRunInput(), NOW)).toThrow(expect.objectContaining({ code: 'locked-run' }));
  });
});

describe('appendRecords', () => {
  it('appends every record of a batch in order, each with its own ID', () => {
    const runDir = path.join(makeScratchDir('security-records-'), 'run');
    appendRecord(runDir, buildRunInput(), NOW);

    const appended = appendRecords(
      runDir,
      [buildObservation(), buildObservation({ observation: 'O02' }), buildRuling({ observation: 'O02' })],
      NOW,
    );

    expect(appended.map(({ id, type }) => [id, type])).toEqual([
      ['r-2', 'observation'],
      ['r-3', 'observation'],
      ['r-4', 'observation-ruling'],
    ]);
    expect(readRunRecords(runDir).slice(1)).toEqual(appended);
  });

  it.each<[string, Parameters<typeof appendRecords>[1], string]>([
    ['a record that the run refuses', [buildObservation(), buildChallenge({ observation: 'O09' })], 'does not contain'],
    ['an observation ID that the batch uses twice', [buildObservation(), buildObservation()], 'already has'],
  ])('appends nothing for a batch with %s', (_case, inputs, message) => {
    const runDir = path.join(makeScratchDir('security-records-'), 'run');
    appendRecord(runDir, buildRunInput(), NOW);

    expect(() => appendRecords(runDir, inputs, NOW)).toThrow(message);
    expect(readRunRecords(runDir)).toHaveLength(1);
  });

  it('refuses a batch for a run without its run record', () => {
    const runDir = path.join(makeScratchDir('security-records-'), 'run');

    expect(() => appendRecords(runDir, [buildObservation()], NOW)).toThrow('the first record of a run');
  });
});

describe('match records and carried observations', () => {
  it('appends a link and an outside-export match, and indexes them', () => {
    const runDir = buildMatchRetest();

    appendRecords(
      runDir,
      [
        buildMatch({ finding: 'M01', observation: 'O06' }),
        buildMatch({ kind: 'outside-export', finding: 'M03', observation: null }),
      ],
      NOW,
    );

    const index = indexRun(readRunRecords(runDir), 'records.jsonl');
    expect(index.matches.map(({ kind, finding }) => [kind, finding])).toEqual([
      ['link', 'M01'],
      ['outside-export', 'M03'],
    ]);
  });

  it.each([
    [
      'an observation carried from a resolved finding',
      buildObservation({ observation: 'O09', sources: [], carriedFrom: 'M01' }),
      'M01 is fixed',
    ],
    ['a match of a finding outside the chain', buildMatch({ finding: 'M99', observation: 'O06' }), 'M99'],
    ['a match of a duplicate', buildMatch({ finding: 'M04', observation: 'O05' }), 'M04 is a duplicate'],
    ['a link to an observation that the run lacks', buildMatch({ finding: 'M02', observation: 'O42' }), 'O42'],
  ])('refuses %s', (_label, input, message) => {
    const runDir = buildMatchRetest();
    const before = readFileSyncOrEmpty(runDir);

    expect(() => appendRecords(runDir, [input], NOW)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining(message) }),
    );
    expect(readFileSyncOrEmpty(runDir)).toBe(before);
  });
});

describe('predecessors', () => {
  it('records the predecessor by path and run ID, and claims it', () => {
    const root = makeScratchDir('security-records-');
    const first = buildSealedReview(root);
    const retest = path.join(root, 'retest');

    const record = appendRecord(retest, buildRunInput({ predecessor: first }), NOW);

    const firstRunId = readChainStatus(first).runId;
    expect(record).toMatchObject({ predecessor: { path: first, runId: firstRunId } });
    expect(JSON.parse(readFileSync(path.join(first, SUCCESSOR_FILE), 'utf8'))).toEqual({
      path: retest,
      runId: record.type === 'run' ? record.runId : '',
    });
  });

  it('refuses a predecessor that is not sealed', () => {
    const root = makeScratchDir('security-records-');
    const first = path.join(root, 'first');
    appendRecord(first, buildRunInput(), NOW);

    expect(() => appendRecord(path.join(root, 'retest'), buildRunInput({ predecessor: first }), NOW)).toThrow(
      expect.objectContaining({ code: 'unsealed-predecessor' }),
    );
  });

  it('refuses a second run that names the same predecessor, unless the first claimant no longer exists', () => {
    const root = makeScratchDir('security-records-');
    const first = buildSealedReview(root);
    appendRecord(path.join(root, 'retest-a'), buildRunInput({ predecessor: first }), NOW);

    expect(() => appendRecord(path.join(root, 'retest-b'), buildRunInput({ predecessor: first }), NOW)).toThrow(
      expect.objectContaining({ code: 'forked-chain', details: { successor: path.join(root, 'retest-a') } }),
    );

    rmSync(path.join(root, 'retest-a'), { recursive: true });
    expect(appendRecord(path.join(root, 'retest-b'), buildRunInput({ predecessor: first }), NOW)).toMatchObject({
      type: 'run',
    });
  });
});

describe('follow-ups', () => {
  it.each<[string, RecordInput[], string]>([
    [
      '`open` on an observation that the reviewer rejected',
      [buildObservation(), buildRuling({ ruling: { decision: 'rejected' } }), buildFollowUp()],
      '`open` for M01 needs O01 confirmed, but it is rejected',
    ],
    [
      '`fixed` on an observation that the reviewer confirmed',
      [buildObservation(), buildRuling(), buildFollowUp({ outcome: 'fixed' })],
      '`fixed` for M01 needs O01 rejected',
    ],
    [
      '`false-positive` on an observation that the reviewer confirmed',
      [buildObservation(), buildRuling(), buildFollowUp({ outcome: 'false-positive' })],
      '`false-positive` for M01 needs O01 rejected',
    ],
    [
      'a follow-up on an observation that the run does not contain',
      [buildFollowUp({ observation: 'O09' })],
      'does not contain observation O09',
    ],
    [
      'a duplicate of a finding outside the chain',
      [buildFollowUp({ outcome: 'duplicate-of', observation: null, duplicateOf: 'M09' })],
      'does not contain finding M09',
    ],
    [
      'a cycle of duplicates',
      [
        buildFollowUp({ outcome: 'duplicate-of', observation: null, duplicateOf: 'M02' }),
        buildFollowUp({ finding: 'M02', outcome: 'duplicate-of', observation: null, duplicateOf: 'M01' }),
      ],
      'closes a cycle',
    ],
  ])('refuses %s', (_label, inputs, message) => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    const last = inputs.length - 1;
    for (const input of inputs.slice(0, last)) appendRecord(retest, input, NOW);

    expect(() => appendRecord(retest, inputs[last] ?? buildFollowUp(), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining(message) }),
    );
  });

  it('refuses a follow-up of a finding that an earlier run found a duplicate', () => {
    const root = makeScratchDir('security-records-');
    const retest = buildRetest(root);
    appendRecord(retest, buildFollowUp({ outcome: 'duplicate-of', observation: null, duplicateOf: 'M02' }), NOW);
    appendRecord(retest, buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }), NOW);
    sealRun(retest, NOW, NO_TEXTS);
    const next = path.join(root, 'next');
    appendRecord(next, buildRunInput({ predecessor: retest }), NOW);

    expect(() => appendRecord(next, buildFollowUp({ outcome: 'not-retested', observation: null }), NOW)).toThrow(
      expect.objectContaining({ message: expect.stringContaining('M01 is a duplicate') }),
    );
  });
});

describe('acceptances', () => {
  it('appends an acceptance of an unresolved earlier finding, and indexes the one in force', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));

    appendRecord(retest, buildAcceptance(), NOW);
    const corrected = appendRecord(retest, buildAcceptance({ severity: 'medium', supersedes: 'r-2' }), NOW);

    expect(readChain(retest).at(-1)?.index.acceptances).toEqual(new Map([['M01', corrected]]));
  });

  it('lets a withdrawal supersede an acceptance of the same run, and withdraw one of an earlier run', () => {
    const root = makeScratchDir('security-records-');
    const retest = buildRetest(root);
    appendRecord(retest, buildAcceptance(), NOW);
    appendRecord(retest, buildAcceptance({ decision: 'withdrawn', severity: null, supersedes: 'r-2' }), NOW);
    appendRecord(retest, buildAcceptance({ finding: 'M02' }), NOW);
    for (const finding of ['M01', 'M02']) {
      appendRecord(retest, buildFollowUp({ finding, outcome: 'not-retested', observation: null }), NOW);
    }
    sealRun(retest, NOW, NO_TEXTS);
    const next = path.join(root, 'next');
    appendRecord(next, buildRunInput({ predecessor: retest }), NOW);

    appendRecord(next, buildAcceptance({ finding: 'M02', decision: 'withdrawn', severity: null }), NOW);

    expect(readChainStatus(next).findings.map(({ acceptance }) => acceptance)).toEqual([null, null]);
  });

  it.each<[string, RecordInput[], string]>([
    ['an acceptance of a finding outside the chain', [buildAcceptance({ finding: 'M09' })], 'does not contain'],
    [
      'a second acceptance that does not supersede the first',
      [buildAcceptance(), buildAcceptance()],
      'already has r-2',
    ],
    [
      'a supersession of an acceptance of another finding',
      [buildAcceptance(), buildAcceptance({ finding: 'M02', supersedes: 'r-2' })],
      'r-2 does not concern M02',
    ],
    [
      'a withdrawal without an acceptance in force',
      [buildAcceptance({ decision: 'withdrawn', severity: null })],
      'M01 has no acceptance to withdraw',
    ],
  ])('refuses %s', (_label, inputs, message) => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    const last = inputs.length - 1;
    for (const input of inputs.slice(0, last)) appendRecord(retest, input, NOW);

    expect(() => appendRecord(retest, inputs[last] ?? buildAcceptance(), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining(message) }),
    );
  });

  it('refuses an acceptance in a first review, and one of a finding that an earlier run resolved', () => {
    const root = makeScratchDir('security-records-');
    const retest = buildRetest(root);
    for (const input of [
      buildObservation({ sources: [], carriedFrom: 'M01' }),
      buildRuling({ ruling: { decision: 'rejected' } }),
      buildFollowUp({ outcome: 'fixed' }),
      buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
    ]) {
      appendRecord(retest, input, NOW);
    }
    sealRun(retest, NOW, NO_TEXTS);
    const next = path.join(root, 'next');
    appendRecord(next, buildRunInput({ predecessor: retest }), NOW);
    const review = path.join(root, 'review');
    appendRecord(review, buildRunInput(), NOW);

    expect(() => appendRecord(next, buildAcceptance(), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining('M01 is fixed') }),
    );
    expect(() => appendRecord(review, buildAcceptance(), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining('does not contain') }),
    );
  });

  it('leaves an accepted finding among those that the seal needs a follow-up for', () => {
    const retest = buildRetest(makeScratchDir('security-records-'));
    appendRecord(retest, buildAcceptance(), NOW);

    expect(listSealGaps(readChain(retest), NO_TEXTS).missing).toEqual(['M01', 'M02']);
  });
});

describe('finding texts', () => {
  it('appends a text for a confirmed observation, and indexes the one in force', () => {
    const runDir = makeScratchDir('security-records-');
    for (const input of [buildRunInput(), buildObservation(), buildRuling(), buildFindingText()]) {
      appendRecord(runDir, input, NOW);
    }

    const corrected = appendRecord(
      runDir,
      buildFindingText({ title: 'Customer records are public', supersedes: 'r-4' }),
      NOW,
    );

    expect(readChain(runDir).at(-1)?.index.texts).toEqual(new Map([['O01', corrected]]));
  });

  it('accepts a ruling and a text for the same observation in one batch', () => {
    const runDir = makeScratchDir('security-records-');
    appendRecord(runDir, buildRunInput(), NOW);
    appendRecord(runDir, buildObservation(), NOW);

    const appended = appendRecords(runDir, [buildRuling(), buildFindingText()], NOW);

    expect(appended.map(({ type }) => type)).toEqual(['observation-ruling', 'finding-text']);
  });

  it.each([
    ['an observation that the run does not contain', [], 'does not contain observation O01'],
    ['an observation without a ruling', [buildObservation()], 'O01 is not ruled'],
    [
      'a rejected observation',
      [buildObservation(), buildRuling({ ruling: { decision: 'rejected' } })],
      'O01 is rejected',
    ],
    [
      'a second text without superseding the first',
      [buildObservation(), buildRuling(), buildFindingText()],
      'O01 already has r-4',
    ],
  ])('refuses a text for %s', (_label, inputs: RecordInput[], message) => {
    const runDir = makeScratchDir('security-records-');
    for (const input of [buildRunInput(), ...inputs]) appendRecord(runDir, input, NOW);

    expect(() => appendRecord(runDir, buildFindingText(), NOW)).toThrow(message);
  });
});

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

// region | Helpers

/** Builds a sealed first review under `root/first` that mints M01 and M02, and returns its directory. */
function buildSealedReview(root: string): string {
  const runDir = path.join(root, 'first');
  for (const input of [
    buildRunInput(),
    buildObservation({ observation: 'O01' }),
    buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
    buildRuling({ observation: 'O01' }),
    buildRuling({ observation: 'O02' }),
  ]) {
    appendRecord(runDir, input, NOW);
  }
  sealRun(runDir, NOW, NO_TEXTS);
  return runDir;
}

/** Builds a sealed first review and an unsealed retest that follows it, and returns the retest's directory. */
function buildRetest(root: string): string {
  const retest = path.join(root, 'retest');
  appendRecord(retest, buildRunInput({ predecessor: buildSealedReview(root) }), NOW);
  return retest;
}

/** Returns the run's `records.jsonl`, or an empty string when it does not exist. */
function readFileSyncOrEmpty(runDir: string): string {
  try {
    return readFileSync(path.join(runDir, 'records.jsonl'), 'utf8');
  } catch {
    return '';
  }
}

// endregion | Helpers

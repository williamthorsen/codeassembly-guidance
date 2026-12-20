import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type CommandResult, runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import { RECORDS_LOCK_FILE } from '../records.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import type { RecordInput } from '../records-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildQueuedRetest } from '../test-utils/build-match-retest.ts';
import { writeRecords } from '../test-utils/build-record-chain.ts';
import {
  buildFindingText,
  buildFollowUp,
  buildObservation,
  buildRuling,
  buildRunInput,
} from '../test-utils/build-records.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';

/** A disposition of every row of the queue that `queueReviewedRun` builds. */
const DISPOSITIONS = [
  { row: 'M01', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
  { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
  {
    row: 'M03',
    disposition: 'changed',
    likelihood: 3,
    impact: 3,
    condition: null,
    reason: 'Any user.',
    reviewer: 'Bo',
  },
  { row: 'semgrep-01', disposition: 'confirmed', reason: 'A constant.' },
  { row: 'U01', disposition: 'confirmed', reason: 'The queue is out of scope.' },
  { row: 'G01', disposition: 'confirmed', reason: 'Build scripts do not ship.' },
];

describe('record, seal, and status', () => {
  it('records a first review and a retest, seals each, and prints each finding across the chain', () => {
    const root = makeScratchDir('security-record-commands-');
    const first = record(root, 'first', [buildRunInput(), buildObservation(), buildRuling(), buildFindingText()]);
    const sealed = runCli(['seal', '--run-dir', 'first'], buildContext(root));
    const retest = record(root, 'retest', [
      buildRunInput({ predecessor: 'first' }),
      buildObservation({ sources: [], carriedFrom: 'M01' }),
      buildRuling({ ruling: { decision: 'rejected' } }),
      buildFollowUp({ outcome: 'fixed' }),
    ]);

    const status = runCli(['status', '--run-dir', 'retest'], buildContext(root));

    expect(first[0]).toEqual({ ok: true, id: 'r-1', runId: expect.any(String) });
    expect(first.slice(1)).toEqual([
      { ok: true, id: 'r-2' },
      { ok: true, id: 'r-3' },
      { ok: true, id: 'r-4' },
    ]);
    expect(sealed).toEqual({ ok: true, id: 'r-5', minted: [{ finding: 'M01', observation: 'O01' }] });
    expect(retest.every((result) => result.ok)).toBe(true);
    expect(readRunRecords(path.join(root, 'retest'))[0]).toMatchObject({
      predecessor: { path: path.join(root, 'first'), runId: first[0]?.['runId'] },
    });
    expect(status).toMatchObject({
      ok: true,
      runId: retest[0]?.['runId'],
      sealed: false,
      findings: [
        {
          finding: 'M01',
          status: 'fixed',
          severity: null,
          earlierSeverity: { severity: 'high' },
          draft: true,
          text: { title: buildFindingText().title, runId: first[0]?.['runId'], record: 'r-4', draft: false },
        },
      ],
    });
  });

  it("mints an absorbing observation with the consolidated one's locations, and lists only the absorber", () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [
      buildRunInput(),
      buildObservation(),
      buildObservation({ observation: 'O02', file: 'src/auth.ts', startLine: 7, endLine: null }),
      buildRuling({ ruling: { decision: 'consolidated', into: ['O02'] } }),
      buildRuling({ observation: 'O02' }),
      buildFindingText({ observation: 'O02' }),
    ]);

    const sealed = runCli(['seal', '--run-dir', 'first'], buildContext(root));
    const status = runCli(['status', '--run-dir', 'first'], buildContext(root));

    expect(sealed).toMatchObject({ ok: true, minted: [{ finding: 'M02', observation: 'O02' }] });
    const records = readRunRecords(path.join(root, 'first'));
    const seal = records.find((stored) => stored.type === 'seal');
    expect(seal?.type === 'seal' ? seal.minted[0]?.evidence.locations?.map(({ file }) => file) : []).toEqual([
      'src/auth.ts',
      buildObservation().file,
    ]);
    expect(status).toMatchObject({ ok: true, findings: [{ finding: 'M02' }] });
  });
});

describe('the journal', () => {
  it('journals each appended record and the seal, without their text', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [buildRunInput(), buildObservation(), buildRuling(), buildFindingText()]);
    runCli(['seal', '--run-dir', 'first'], buildContext(root));

    expect(readJournal(path.join(root, 'first')).map(({ type, subjects, data }) => ({ type, subjects, data }))).toEqual(
      [
        { type: 'record-appended', subjects: ['r-1'], data: expect.objectContaining({ recordType: 'run' }) },
        {
          type: 'record-appended',
          subjects: ['r-2', 'O01'],
          data: { stage: null, recordType: 'observation', authorKind: 'agent', reasonFile: 'records.jsonl' },
        },
        { type: 'record-appended', subjects: ['r-3', 'O01'], data: expect.objectContaining({ authorKind: 'person' }) },
        {
          type: 'record-appended',
          subjects: ['r-4', 'O01'],
          data: expect.objectContaining({ recordType: 'finding-text', authorKind: 'person' }),
        },
        { type: 'run-sealed', subjects: ['r-5', 'M01'], data: { stage: null, counts: { minted: 1 } } },
      ],
    );
  });
});

describe('refusals', () => {
  it('reports invalid-input for a record that fails its schema or the run, and appends nothing', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'run', [buildRunInput()]);

    const results = record(root, 'run', [buildFollowUp({ observation: null }), buildRuling()]);

    expect(results).toEqual([
      expect.objectContaining({ ok: false, error: 'invalid-input', message: expect.stringContaining('`open` needs') }),
      expect.objectContaining({ ok: false, error: 'invalid-input', message: expect.stringContaining('O01') }),
    ]);
    expect(readRunRecords(path.join(root, 'run'))).toHaveLength(1);
  });

  it('reports sealed-run, forked-chain, and unsealed-predecessor', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [buildRunInput()]);
    const unsealed = record(root, 'early', [buildRunInput({ predecessor: 'first' })]);
    runCli(['seal', '--run-dir', 'first'], buildContext(root));
    record(root, 'retest-a', [buildRunInput({ predecessor: 'first' })]);

    expect(unsealed[0]).toMatchObject({ ok: false, error: 'unsealed-predecessor' });
    expect(record(root, 'retest-b', [buildRunInput({ predecessor: 'first' })])[0]).toMatchObject({
      ok: false,
      error: 'forked-chain',
      successor: path.join(root, 'retest-a'),
    });
    expect(record(root, 'first', [buildObservation()])[0]).toMatchObject({ ok: false, error: 'sealed-run' });
    expect(runCli(['seal', '--run-dir', 'first'], buildContext(root))).toMatchObject({ error: 'sealed-run' });
  });

  it('reports missing-rulings, contradicting-follow-ups, and missing-follow-ups with their IDs', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [
      buildRunInput(),
      buildObservation(),
      buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
      buildRuling(),
    ]);
    const unruled = runCli(['seal', '--run-dir', 'first'], buildContext(root));
    record(root, 'first', [
      buildRuling({ observation: 'O02' }),
      buildFindingText(),
      buildFindingText({ observation: 'O02' }),
    ]);
    runCli(['seal', '--run-dir', 'first'], buildContext(root));
    record(root, 'retest', [
      buildRunInput({ predecessor: 'first' }),
      buildObservation(),
      buildRuling(),
      buildFollowUp(),
      buildRuling({ ruling: { decision: 'rejected' }, supersedes: 'r-3' }),
    ]);
    const contradicting = runCli(['seal', '--run-dir', 'retest'], buildContext(root));
    record(root, 'retest', [buildFollowUp({ outcome: 'fixed', supersedes: 'r-4' })]);

    const missing = runCli(['seal', '--run-dir', 'retest'], buildContext(root));

    expect(unruled).toMatchObject({ ok: false, error: 'missing-rulings', observations: ['O02'] });
    expect(contradicting).toMatchObject({ ok: false, error: 'contradicting-follow-ups', findings: ['M01'] });
    expect(missing).toMatchObject({ ok: false, error: 'missing-follow-ups', findings: ['M02'] });
  });

  it('reports missing-finding-texts in a run begun under brief 24, and seals a run begun under brief 23 without them', () => {
    const root = makeScratchDir('security-record-commands-');
    for (const runDir of ['current', 'earlier'])
      record(root, runDir, [buildRunInput(), buildObservation(), buildRuling()]);
    writeFileSync(path.join(root, 'earlier', 'run.json'), JSON.stringify({ briefVersion: 23, stages: {} }));

    expect(runCli(['seal', '--run-dir', 'current'], buildContext(root))).toMatchObject({
      ok: false,
      error: 'missing-finding-texts',
      observations: ['O01'],
    });
    expect(runCli(['seal', '--run-dir', 'earlier'], buildContext(root))).toMatchObject({ ok: true });
  });

  it('refuses to seal an observation consolidated into one that is not confirmed', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [
      buildRunInput(),
      buildObservation(),
      buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
      buildRuling({ ruling: { decision: 'consolidated', into: ['O02'] } }),
      buildRuling({ observation: 'O02', ruling: { decision: 'rejected' } }),
    ]);

    const sealed = runCli(['seal', '--run-dir', 'first'], buildContext(root));

    expect(sealed).toMatchObject({ ok: false, error: 'invalid-records' });
    expect(JSON.stringify(sealed)).toContain('consolidated into one that is not confirmed: O01');
  });

  it('refuses a follow-up resting on a consolidated observation', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [buildRunInput(), buildObservation(), buildRuling(), buildFindingText()]);
    runCli(['seal', '--run-dir', 'first'], buildContext(root));

    const results = record(root, 'retest', [
      buildRunInput({ predecessor: 'first' }),
      buildObservation(),
      buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
      buildRuling({ ruling: { decision: 'consolidated', into: ['O02'] } }),
      buildRuling({ observation: 'O02' }),
      buildFollowUp(),
    ]);

    expect(results.at(-1)).toMatchObject({ ok: false });
    expect(JSON.stringify(results.at(-1))).toContain('needs O01 confirmed, but it is consolidated');
  });

  it('reports missing-records, predecessor-mismatch, invalid-records, and locked-run', () => {
    const root = makeScratchDir('security-record-commands-');
    record(root, 'first', [buildRunInput()]);
    runCli(['seal', '--run-dir', 'first'], buildContext(root));
    record(root, 'retest', [buildRunInput({ predecessor: 'first' })]);
    const [manifest, ...rest] = readRunRecords(path.join(root, 'first'));
    writeRecords(path.join(root, 'first'), [{ ...manifest, runId: '00000000-0000-4000-8000-000000000009' }, ...rest]);

    expect(runCli(['status', '--run-dir', 'none'], buildContext(root))).toMatchObject({ error: 'missing-records' });
    expect(runCli(['status', '--run-dir', 'retest'], buildContext(root))).toMatchObject({
      error: 'predecessor-mismatch',
    });
    appendFileSync(path.join(root, 'first', RECORDS_FILE), 'not json\n');
    expect(runCli(['status', '--run-dir', 'first'], buildContext(root))).toMatchObject({ error: 'invalid-records' });
    writeFileSync(path.join(root, 'retest', RECORDS_LOCK_FILE), '1\n');
    expect(runCli(['seal', '--run-dir', 'retest'], buildContext(root))).toMatchObject({ error: 'locked-run' });
  });
});

describe('rule', () => {
  it("appends each finding row's ruling by its reviewer, and leaves the other rows unruled", () => {
    const runDir = queueReviewedRun(DISPOSITIONS);

    const result = rule(runDir);

    expect(result).toEqual({ ok: true, appended: ['r-5', 'r-6', 'r-7'], unchanged: 0 });
    expect(listRulings(runDir)).toEqual([
      {
        observation: 'O01',
        by: { kind: 'person', name: 'Ada' },
        ruling: { decision: 'confirmed', likelihood: 2, impact: 3, condition: null },
        reason: 'The cookie is sent over HTTP.',
        supersedes: null,
      },
      {
        observation: 'O02',
        by: { kind: 'person', name: 'Ada' },
        ruling: { decision: 'rejected' },
        reason: 'The refuter is right.',
        supersedes: null,
      },
      {
        observation: 'O03',
        by: { kind: 'person', name: 'Bo' },
        ruling: { decision: 'confirmed', likelihood: 3, impact: 3, condition: null },
        reason: 'Any user.',
        supersedes: null,
      },
    ]);
  });

  it('appends nothing on a rerun, and supersedes only the ruling whose disposition changed', () => {
    const runDir = queueReviewedRun(DISPOSITIONS);
    rule(runDir);

    const rerun = rule(runDir);
    writeDispositions(
      runDir,
      DISPOSITIONS.map((entry) => (entry.row === 'M02' ? { ...entry, reason: 'The query is parameterized.' } : entry)),
    );
    const changed = rule(runDir);

    expect(rerun).toEqual({ ok: true, appended: [], unchanged: 3 });
    expect(changed).toEqual({ ok: true, appended: ['r-8'], unchanged: 2 });
    expect(listRulings(runDir).at(-1)).toMatchObject({ observation: 'O02', supersedes: 'r-6' });
  });

  it('appends a consolidating ruling, nothing on a rerun, and a superseding one when its rows change', () => {
    const consolidated = { row: 'M02', disposition: 'consolidated', into: ['M01'], reason: 'The same flaw as M01.' };
    const items = DISPOSITIONS.map((entry) => (entry.row === 'M02' ? consolidated : entry));
    const runDir = queueReviewedRun(items);

    expect(rule(runDir)).toMatchObject({ ok: true, unchanged: 0 });
    expect(rule(runDir)).toEqual({ ok: true, appended: [], unchanged: 3 });
    writeDispositions(
      runDir,
      items.map((entry) => (entry.row === 'M02' ? { ...consolidated, into: ['M01', 'M03'] } : entry)),
    );
    const changed = rule(runDir);

    expect(changed).toMatchObject({ ok: true, unchanged: 2 });
    const o02 = listRulings(runDir).filter(({ observation }) => observation === 'O02');
    expect(o02.map(({ ruling, supersedes }) => [ruling, supersedes === null])).toEqual([
      [{ decision: 'consolidated', into: ['O01'] }, true],
      [{ decision: 'consolidated', into: ['O01', 'O03'] }, false],
    ]);
  });

  it('lets a first review seal, minting each confirmed observation as a finding', () => {
    const runDir = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(runDir, [buildTextEntry('M01'), buildTextEntry('M03')]);
    rule(runDir);

    const sealed = runCli(['seal', '--run-dir', runDir], buildContext('/nowhere'));
    const status = runCli(['status', '--run-dir', runDir], buildContext('/nowhere'));

    expect(sealed).toMatchObject({
      ok: true,
      minted: [
        { finding: 'M01', observation: 'O01' },
        { finding: 'M03', observation: 'O03' },
      ],
    });
    expect(status).toMatchObject({ sealed: true, findings: [{ status: 'open' }, { status: 'open' }] });
  });

  it('journals each appended ruling with its observation', () => {
    const runDir = queueReviewedRun(DISPOSITIONS);

    rule(runDir);

    const ruled = { recordType: 'observation-ruling', authorKind: 'person' };
    expect(readJournal(runDir).slice(-3)).toEqual([
      expect.objectContaining({
        type: 'record-appended',
        subjects: ['r-5', 'O01'],
        data: expect.objectContaining(ruled),
      }),
      expect.objectContaining({
        type: 'record-appended',
        subjects: ['r-6', 'O02'],
        data: expect.objectContaining(ruled),
      }),
      expect.objectContaining({
        type: 'record-appended',
        subjects: ['r-7', 'O03'],
        data: expect.objectContaining(ruled),
      }),
    ]);
  });

  it('reports undisposed-items, sealed-run, and missing-records, and appends nothing', () => {
    const undisposed = queueReviewedRun(DISPOSITIONS.filter(({ row }) => row !== 'U01'));
    const sealed = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(sealed, [buildTextEntry('M01'), buildTextEntry('M03')]);
    rule(sealed);
    runCli(['seal', '--run-dir', sealed], buildContext('/nowhere'));
    const unrecorded = queueReviewedRun(DISPOSITIONS);
    rmSync(path.join(unrecorded, RECORDS_FILE));

    expect(rule(undisposed)).toMatchObject({ ok: false, error: 'undisposed-items', rows: ['U01'] });
    expect(listRulings(undisposed)).toEqual([]);
    expect(rule(sealed)).toMatchObject({ ok: false, error: 'sealed-run' });
    expect(rule(unrecorded)).toMatchObject({ ok: false, error: 'missing-records' });
  });
});

describe('rule with finding texts', () => {
  it('appends each approved text after the rulings, nothing on a rerun, and supersedes a text that changed', () => {
    const runDir = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(runDir, [buildTextEntry('M01'), buildTextEntry('M03', { reviewer: 'Bo' })]);

    const first = rule(runDir);
    const rerun = rule(runDir);
    writeFindingTexts(runDir, [
      buildTextEntry('M01', { title: 'Session cookies travel in clear text' }),
      buildTextEntry('M03', { reviewer: 'Bo' }),
    ]);
    const changed = rule(runDir);

    expect(first).toEqual({ ok: true, appended: ['r-5', 'r-6', 'r-7', 'r-8', 'r-9'], unchanged: 0 });
    expect(rerun).toEqual({ ok: true, appended: [], unchanged: 5 });
    expect(changed).toEqual({ ok: true, appended: ['r-10'], unchanged: 4 });
    expect(listTexts(runDir)).toEqual([
      ['O01', 'Ada', 'M01 in plain words', null],
      ['O03', 'Bo', 'M03 in plain words', null],
      ['O01', 'Ada', 'Session cookies travel in clear text', 'r-8'],
    ]);
  });

  it("records a text's approved locations and weakness, and supersedes a text whose locations changed", () => {
    const runDir = queueReviewedRun(DISPOSITIONS);
    const locations = [{ file: 'app/session.ts', startLine: 4, endLine: 6 }];
    const weakness = { cwe: 'CWE-614', name: 'Sensitive Cookie Without Secure Attribute' };
    writeFindingTexts(runDir, [buildTextEntry('M01', { locations, weakness })]);

    rule(runDir);
    const rerun = rule(runDir);
    const added = { file: 'app/session.ts', startLine: 9, endLine: null };
    writeFindingTexts(runDir, [buildTextEntry('M01', { locations: [...locations, added], weakness })]);
    const changed = rule(runDir);

    expect(rerun).toMatchObject({ ok: true, appended: [] });
    expect(changed).toMatchObject({ ok: true, appended: ['r-9'] });
    const texts = readRunRecords(runDir).filter((stored) => stored.type === 'finding-text');
    expect(texts[0]).toMatchObject({ observation: 'O01', locations, weakness, supersedes: null });
    expect(texts[1]).toMatchObject({ locations: [...locations, added], supersedes: texts[0]?.id });
  });

  it('refuses a text that states a condition, which only `convert` records', () => {
    const runDir = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(runDir, [buildTextEntry('M01', { condition: 'when the site is served over HTTP' })]);

    expect(rule(runDir)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('only `convert` records'),
    });
  });

  it('journals each appended text with its observation', () => {
    const runDir = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(runDir, [buildTextEntry('M01')]);

    rule(runDir);

    expect(readJournal(runDir).at(-1)).toEqual(
      expect.objectContaining({
        type: 'record-appended',
        subjects: ['r-8', 'O01'],
        data: expect.objectContaining({ recordType: 'finding-text', authorKind: 'person' }),
      }),
    );
  });

  it('refuses a text for a rejected finding, and one for a row that the queue lacks, and appends nothing', () => {
    const rejected = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(rejected, [buildTextEntry('M02')]);
    const unknown = queueReviewedRun(DISPOSITIONS);
    writeFindingTexts(unknown, [buildTextEntry('M09')]);

    expect(rule(rejected)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('O02 is rejected'),
    });
    expect(listRulings(rejected)).toEqual([]);
    expect(rule(unknown)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('no finding row M09'),
    });
  });
});

describe('rule in a retest', () => {
  /** A confirmation of each finding row of `buildQueuedRetest`'s retest. */
  const CONFIRMED_ITEMS = ['M06', 'M07', 'M08'].map((row) => ({ row, disposition: 'confirmed', reason: 'Holds.' }));

  it("records each follow-up on its row's link, or on the finding row that the entry names", () => {
    const runDir = buildQueuedRetest();
    writeRetestDispositions(runDir, [
      { finding: 'M01', outcome: 'open', observation: 'M06', reason: 'M06 is the same missing check.' },
      { finding: 'M02', outcome: 'open', reason: 'Still concatenated.', reviewer: 'Bo' },
      { finding: 'M03', outcome: 'not-retested', reason: 'app/gone.ts was deleted.' },
    ]);

    const result = rule(runDir);

    expect(result).toMatchObject({ ok: true, unchanged: 0 });
    expect(result['appended']).toHaveLength(6);
    expect(listFollowUps(runDir)).toEqual([
      ['M01', 'open', 'O06', null, 'Ada'],
      ['M02', 'open', 'O08', null, 'Bo'],
      ['M03', 'not-retested', null, null, 'Ada'],
    ]);
  });

  it('appends nothing on a rerun, and counts each follow-up in force as unchanged', () => {
    const runDir = buildQueuedRetest();
    writeRetestDispositions(runDir, [{ finding: 'M02', outcome: 'open', reason: 'Still concatenated.' }]);
    rule(runDir);

    expect(rule(runDir)).toEqual({ ok: true, appended: [], unchanged: 4 });
  });

  it('supersedes a follow-up in force whose outcome changed', () => {
    const runDir = buildQueuedRetest();
    writeRetestDispositions(runDir, [{ finding: 'M03', outcome: 'not-retested', reason: 'Deleted.' }]);
    rule(runDir);
    writeRetestDispositions(runDir, [{ finding: 'M03', outcome: 'duplicate-of', duplicateOf: 'M02', reason: 'Same.' }]);

    expect(rule(runDir)).toMatchObject({ ok: true, unchanged: 3 });
    expect(listFollowUps(runDir).at(-1)).toEqual(['M03', 'duplicate-of', null, 'M02', 'Ada']);
    expect(readRunRecords(runDir).at(-1)).toMatchObject({ type: 'follow-up', supersedes: expect.any(String) });
  });

  it('records each acceptance once, supersedes one that changed, and reports each in `status`', () => {
    const runDir = buildQueuedRetest();
    const accepted = { decision: 'accepted', decidedBy: 'Client CISO', decidedOn: '2026-12-01' };
    const followUps = [{ finding: 'M02', outcome: 'open', reason: 'Still concatenated.' }];
    writeRetestDispositions(runDir, followUps, [{ finding: 'M02', ...accepted, severity: 'low' }]);

    const first = rule(runDir);
    const rerun = rule(runDir);
    const current = readSeverityOf(runDir, 'M02');
    writeRetestDispositions(runDir, followUps, [
      { finding: 'M02', ...accepted, severity: current },
      { finding: 'M03', ...accepted, severity: 'low', reviewer: 'Bo' },
    ]);
    const changed = rule(runDir);

    expect(current).not.toBe('low');
    expect(first['appended']).toHaveLength(5);
    expect(rerun).toEqual({ ok: true, appended: [], unchanged: 5 });
    expect(changed).toMatchObject({ ok: true, unchanged: 4 });
    expect(readRunRecords(runDir).slice(-2)).toMatchObject([
      { type: 'acceptance', finding: 'M02', severity: current, supersedes: expect.any(String), by: { name: 'Ada' } },
      { type: 'acceptance', finding: 'M03', severity: 'low', supersedes: null, by: { name: 'Bo' } },
    ]);
    expect(readJournal(runDir).at(-1)).toMatchObject({
      type: 'record-appended',
      subjects: [expect.any(String), 'M03'],
      data: { recordType: 'acceptance', authorKind: 'person' },
    });
    const status = runCli(['status', '--run-dir', runDir], buildContext('/nowhere'));
    expect(status['findings']).toMatchObject([
      { finding: 'M01', acceptance: null },
      { finding: 'M02', acceptance: { state: 'held', severity: current, decidedBy: 'Client CISO', draft: true } },
      { finding: 'M03', acceptance: { severity: 'low', draft: true } },
      { finding: 'M04', acceptance: null },
      {},
      {},
    ]);
  });

  it('refuses an acceptance of a resolved finding as invalid-input, and appends no ruling either', () => {
    const runDir = buildQueuedRetest();
    const entry = { finding: 'M01', decision: 'accepted', decidedBy: 'CISO', decidedOn: '2026-12-01', severity: 'low' };
    writeRetestDispositions(runDir, [], [entry]);
    const before = readRunRecords(runDir).length;

    expect(rule(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(readRunRecords(runDir)).toHaveLength(before);
  });

  it.each([
    ['a finding without a follow-up row', { finding: 'M04', outcome: 'not-retested', reason: 'A duplicate.' }],
    [
      'an observation that is not a finding row',
      { finding: 'M01', outcome: 'open', observation: 'M02', reason: 'The same flaw.' },
    ],
    ['an outcome that contradicts its ruling', { finding: 'M02', outcome: 'fixed', reason: 'Bound now.' }],
    ['`not-retested` for a retested finding', { finding: 'M02', outcome: 'not-retested', reason: 'Not checked.' }],
    [
      'an entry that the follow-up record refuses',
      { finding: 'M03', outcome: 'not-retested', observation: 'M06', reason: 'app/gone.ts was deleted.' },
    ],
  ])('refuses %s as invalid-input, and appends no ruling either', (_case, entry) => {
    const runDir = buildQueuedRetest();
    writeRetestDispositions(runDir, [entry]);
    const before = readRunRecords(runDir).length;

    expect(rule(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(readRunRecords(runDir)).toHaveLength(before);
  });

  /** Returns the severity level that `status` reports for a finding of the run's chain. */
  function readSeverityOf(runDir: string, finding: string): string {
    const status = runCli(['status', '--run-dir', runDir], buildContext('/nowhere'));
    const parsed = z
      .array(z.looseObject({ finding: z.string(), severity: z.looseObject({ severity: z.string() }).nullable() }))
      .parse(status['findings']);
    return parsed.find((candidate) => candidate.finding === finding)?.severity?.severity ?? '';
  }

  /** Writes `dispositions.json` confirming each finding row, with the follow-up and acceptance entries, by Ada. */
  function writeRetestDispositions(
    runDir: string,
    followUps: ReadonlyArray<Record<string, unknown>>,
    acceptances: ReadonlyArray<Record<string, unknown>> = [],
  ): void {
    const file = path.join(runDir, 'dispositions.json');
    writeFileSync(file, JSON.stringify({ reviewer: 'Ada', items: CONFIRMED_ITEMS, followUps, acceptances }));
  }
});

// region | Helpers

/** Builds an entry of `finding-texts.json` for the row, whose title names the row. */
function buildTextEntry(row: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    row,
    title: `${row} in plain words`,
    description: 'An attacker on the network can take over a signed-in session.',
    attackPath: 'Read the cookie from an unencrypted request, then replay it.',
    fix: 'Mark the session cookie Secure.',
    ...overrides,
  };
}

/** Lists the run's follow-ups in force as finding, outcome, observation, duplicate, and reviewer. */
function listFollowUps(runDir: string): Array<[string, string, string | null, string | null, string]> {
  const records = readRunRecords(runDir);
  const superseded = new Set(records.map((stored) => (stored.type === 'follow-up' ? stored.supersedes : null)));
  return records.flatMap((stored) =>
    stored.type === 'follow-up' && !superseded.has(stored.id)
      ? [[stored.finding, stored.outcome, stored.observation, stored.duplicateOf, stored.by.name]]
      : [],
  );
}

/** Lists the run's observation rulings without the fields that `record` assigns. */
function listRulings(runDir: string): Array<Record<string, unknown>> {
  return readRunRecords(runDir).flatMap((stored) => {
    if (stored.type !== 'observation-ruling') return [];
    const { id: _id, at: _at, type: _type, ...ruling } = stored;
    return [ruling];
  });
}

/** Lists each finding text of the run as its observation, reviewer, title, and the record that it supersedes. */
function listTexts(runDir: string): Array<[string, string, string, string | null]> {
  return readRunRecords(runDir).flatMap((stored) =>
    stored.type === 'finding-text' ? [[stored.observation, stored.by.name, stored.title, stored.supersedes]] : [],
  );
}

/** Builds a reviewed run, queues it, and writes `dispositions.json` with the entries. */
function queueReviewedRun(items: ReadonlyArray<Record<string, unknown>>): string {
  const runDir = buildReviewedRun();
  const flags = ['--sensitive', 'app/auth', '--unread-reason', 'scripts=Out of time.'];
  const queued = runCli(['queue', '--run-dir', runDir, ...flags], buildContext('/nowhere'));
  if (!queued.ok) throw new Error(`queue failed: ${queued.message}`);
  writeDispositions(runDir, items);
  return runDir;
}

/** Writes each record to a file and runs `record` on it in `runDir`, under `root`, returning each result. */
function record(root: string, runDir: string, inputs: readonly RecordInput[]): CommandResult[] {
  return inputs.map((input, index) => {
    const file = path.join(root, `${runDir}-input-${index}.json`);
    writeFileSync(file, JSON.stringify(input));
    return runCli(['record', '--run-dir', runDir, '--file', file], buildContext(root));
  });
}

/** Runs `rule` on the run. */
function rule(runDir: string): CommandResult {
  return runCli(['rule', '--run-dir', runDir], buildContext('/nowhere'));
}

/** Writes `dispositions.json` with the entries, by the reviewer Ada unless an entry names another. */
function writeDispositions(runDir: string, items: ReadonlyArray<Record<string, unknown>>): void {
  writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items }));
}

/** Writes `finding-texts.json` with the entries, by the reviewer Ada unless an entry names another. */
function writeFindingTexts(runDir: string, texts: ReadonlyArray<Record<string, unknown>>): void {
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
}

// endregion | Helpers

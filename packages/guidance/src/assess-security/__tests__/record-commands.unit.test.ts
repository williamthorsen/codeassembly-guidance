import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type CommandResult, runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import { RECORDS_LOCK_FILE } from '../records.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import type { RecordInput } from '../records-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { writeRecords } from '../test-utils/build-record-chain.ts';
import {
  buildFindingText,
  buildFollowUp,
  buildObservation,
  buildRuling,
  buildRunInput,
} from '../test-utils/build-records.ts';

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

// region | Helpers

/** Writes each record to a file and runs `record` on it in `runDir`, under `root`, returning each result. */
function record(root: string, runDir: string, inputs: readonly RecordInput[]): CommandResult[] {
  return inputs.map((input, index) => {
    const file = path.join(root, `${runDir}-input-${index}.json`);
    writeFileSync(file, JSON.stringify(input));
    return runCli(['record', '--run-dir', runDir, '--file', file], buildContext(root));
  });
}

// endregion | Helpers

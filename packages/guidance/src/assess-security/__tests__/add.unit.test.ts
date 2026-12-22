import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { readJournal } from '../journal.ts';
import { AddedFileSchema, AdditionsRecordSchema, MergedItemSchema } from '../merge-schemas.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { ADDED_FINDING, ADDED_LIMIT, ADDING_REVIEWER, buildAddedRun, runAdd } from '../test-utils/build-added-run.ts';
import { buildCompleteQueueRun } from '../test-utils/build-complete-queue-run.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildQueuedRetest } from '../test-utils/build-match-retest.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { readAllFiles } from '../test-utils/read-all-files.ts';
import { recordBrief } from '../test-utils/record-brief.ts';

const ADDITIONS = { reviewer: ADDING_REVIEWER, findings: [ADDED_FINDING] };

const HELPER_AUTHOR = { kind: 'agent', name: 'assess-security' };

describe('add', () => {
  it('reads the lens files beside the brief that the run record records', () => {
    const runDir = buildCompleteQueueRun();
    recordBrief(runDir);
    const file = path.join(runDir, 'additions-input.json');
    writeFileSync(file, JSON.stringify(ADDITIONS));

    const result = runCli(['add', '--run-dir', runDir, '--file', file], buildContext('/nowhere'));

    expect(result).toMatchObject({ ok: true, items: ['M04'] });
  });

  it("adds a round numbered after the run, records each finding as the reviewer's, and writes its refuter input", () => {
    const runDir = buildCompleteQueueRun();
    const merged = readFileSync(path.join(runDir, 'merged.json'), 'utf8');
    const reports = readAllFiles(path.join(runDir, 'lenses'));

    const result = runAdd(runDir, ADDITIONS);

    expect(result).toEqual({
      ok: true,
      output: 'added.json',
      round: 1,
      items: ['M04'],
      limits: [],
      input: 'additions/round-01.json',
      refuterInput: 'additions/refuter-input-01.json',
      refutation: 'additions/refutation-01.json',
      counts: { findings: 1, limits: 0 },
    });
    expect(readFileSync(path.join(runDir, 'merged.json'), 'utf8')).toBe(merged);
    expect(readAllFiles(path.join(runDir, 'lenses'))).toEqual(reports);
    expect(readAdded(runDir).items).toMatchObject([
      {
        id: 'M04',
        sources: [],
        severities: [{ likelihood: 2, impact: 3, severity: 'high', sources: [] }],
        added: {
          reviewer: ADDING_REVIEWER,
          round: 1,
          reason: ADDED_FINDING.reason,
          lens: 'lenses/owasp-top-10.md',
          entry: 'A01',
        },
      },
    ]);
    expect(readRunRecords(runDir).at(-1)).toMatchObject({
      type: 'observation',
      by: { kind: 'person', name: ADDING_REVIEWER },
      observation: 'O04',
      sources: [],
      carriedFrom: null,
      addedBy: ADDING_REVIEWER,
      references: expect.arrayContaining([expect.any(String)]),
    });
    expect(readJson(path.join(runDir, 'additions', 'refuter-input-01.json'))).toEqual([
      expect.objectContaining({ id: 'M04', file: 'app/db.ts', flaw: ADDED_FINDING.flaw }),
    ]);
    expect(readJson(path.join(runDir, 'additions', 'round-01.json'))).toEqual(ADDITIONS);
    expect(readRunRecord(runDir).additions).toEqual({
      output: 'added.json',
      rounds: [
        {
          round: 1,
          input: 'additions/round-01.json',
          refuterInput: 'additions/refuter-input-01.json',
          refutation: 'additions/refutation-01.json',
          counts: { findings: 1, limits: 0 },
        },
      ],
    });
    expect(readJournal(runDir).filter(({ type }) => type === 'finding-added')).toMatchObject([
      { subjects: ['M04'], data: { stage: null, round: 1, reasonFile: 'additions/round-01.json' } },
    ]);
  });

  it('numbers a later round after the earlier ones, whoever adds it', () => {
    const runDir = buildAddedRun();

    const result = runAdd(runDir, {
      reviewer: 'Bo',
      findings: [ADDED_FINDING, { ...ADDED_FINDING, startLine: 9, endLine: null }],
    });

    expect(result).toMatchObject({ ok: true, round: 2, items: ['M05', 'M06'] });
    expect(readAdded(runDir).items.map(({ id, added }) => [id, added?.reviewer, added?.round])).toEqual([
      ['M04', ADDING_REVIEWER, 1],
      ['M05', 'Bo', 2],
      ['M06', 'Bo', 2],
    ]);
    expect(readRunRecord(runDir).additions?.rounds.map(({ round }) => round)).toEqual([1, 2]);
  });

  it("numbers a retest's addition after its carried item and the chain's findings", () => {
    const runDir = buildQueuedRetest();

    const result = runAdd(runDir, ADDITIONS);

    expect(result).toMatchObject({ ok: true, items: ['M09'] });
  });

  it('refuses a run before brief 25, a run with a report, a run without a queue, and a sealed run', () => {
    const early = buildCompleteQueueRun();
    updateRunRecord(early, (record) => ({ ...record, briefVersion: 24 }));
    const sealed = buildCompleteQueueRun();
    const id = `r-${readRunRecords(sealed).length + 1}`;
    const seal = { id, at: '2026-12-19T10:00:00.000Z', type: 'seal', by: HELPER_AUTHOR, minted: [] };
    appendFileSync(path.join(sealed, RECORDS_FILE), `${JSON.stringify(seal)}\n`);

    expect(runAdd(early, ADDITIONS)).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(runAdd(buildReportedRun(), ADDITIONS)).toMatchObject({ ok: false, error: 'invalid-args' });
    expect(runAdd(buildReviewedRun(), ADDITIONS)).toMatchObject({ ok: false, error: 'missing-queue' });
    expect(runAdd(sealed, ADDITIONS)).toMatchObject({ ok: false, error: 'sealed-run' });
    expect(existsSync(path.join(sealed, 'added.json'))).toBe(false);
  });

  it.each([
    ['an entry that the lens lacks', { ...ADDED_FINDING, entry: 'A99' }, 'has no entry A99'],
    ['a location outside the export', { ...ADDED_FINDING, file: 'app/gone.ts' }, 'not in the export'],
    ['a finding without a reason', { ...ADDED_FINDING, reason: ' ' }, 'reason'],
  ])('refuses %s and writes nothing', (_label, finding, message) => {
    const runDir = buildCompleteQueueRun();
    const records = readFileSync(path.join(runDir, RECORDS_FILE), 'utf8');

    const result = runAdd(runDir, { reviewer: ADDING_REVIEWER, findings: [finding] });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input', message: expect.stringContaining(message) });
    expect(readFileSync(path.join(runDir, RECORDS_FILE), 'utf8')).toBe(records);
    expect(existsSync(path.join(runDir, 'added.json'))).toBe(false);
    expect(readRunRecord(runDir).additions).toBeUndefined();
  });

  it('prints its schema as the `additions` kind', () => {
    const result = runCli(['schema', '--kind', 'additions'], buildContext('/'));

    expect(result).toMatchObject({
      ok: true,
      kind: 'additions',
      schema: { required: ['reviewer'], properties: { limits: expect.any(Object) } },
    });
  });
});

describe('add with limits', () => {
  it('records a limits-only round without observations or a refuter input, and journals each limit', () => {
    const runDir = buildCompleteQueueRun();
    const records = readFileSync(path.join(runDir, RECORDS_FILE), 'utf8');

    const result = runAdd(runDir, { reviewer: ADDING_REVIEWER, limits: [ADDED_LIMIT] });

    expect(result).toEqual({
      ok: true,
      output: 'added.json',
      round: 1,
      items: [],
      limits: ['L01'],
      input: 'additions/round-01.json',
      refuterInput: null,
      refutation: null,
      counts: { findings: 0, limits: 1 },
    });
    expect(readAdded(runDir)).toEqual({
      items: [],
      limits: [{ id: 'L01', ...ADDED_LIMIT, reviewer: ADDING_REVIEWER, round: 1 }],
    });
    expect(readFileSync(path.join(runDir, RECORDS_FILE), 'utf8')).toBe(records);
    expect(existsSync(path.join(runDir, 'additions', 'refuter-input-01.json'))).toBe(false);
    expect(readJournal(runDir).filter(({ type }) => type === 'limit-added')).toMatchObject([
      { subjects: ['L01'], data: { round: 1, reasonFile: 'additions/round-01.json' } },
    ]);
  });

  it('numbers limits across rounds, beside the findings of a mixed round', () => {
    const runDir = buildCompleteQueueRun();
    runAdd(runDir, { reviewer: ADDING_REVIEWER, limits: [ADDED_LIMIT] });

    const result = runAdd(runDir, {
      reviewer: 'Bo',
      findings: [ADDED_FINDING],
      limits: [{ subject: 'The CDN headers', reason: 'Set outside the repository.' }],
    });

    expect(result).toMatchObject({ ok: true, round: 2, items: ['M04'], limits: ['L02'] });
    expect(readAdded(runDir).limits.map(({ id, reviewer, round }) => [id, reviewer, round])).toEqual([
      ['L01', ADDING_REVIEWER, 1],
      ['L02', 'Bo', 2],
    ]);
  });

  it('refuses limits before brief 26, a row that the queue lacks, and a round without entries', () => {
    const early = buildCompleteQueueRun();
    updateRunRecord(early, (record) => ({ ...record, briefVersion: 25 }));
    const runDir = buildCompleteQueueRun();

    expect(runAdd(early, { reviewer: ADDING_REVIEWER, limits: [ADDED_LIMIT] })).toMatchObject({
      ok: false,
      error: 'invalid-args',
      message: expect.stringContaining('from brief 26'),
    });
    expect(runAdd(early, ADDITIONS)).toMatchObject({ ok: true });
    expect(runAdd(runDir, { reviewer: ADDING_REVIEWER, limits: [{ ...ADDED_LIMIT, row: 'C99' }] })).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('C99'),
    });
    expect(runAdd(runDir, { reviewer: ADDING_REVIEWER })).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('findings or limits'),
    });
    expect(existsSync(path.join(runDir, 'added.json'))).toBe(false);
  });

  it('reads an added file and a run record written before limits', () => {
    const runDir = buildAddedRun();
    const legacy = { items: readAdded(runDir).items };

    expect(AddedFileSchema.parse(legacy).limits).toEqual([]);
    expect(
      AdditionsRecordSchema.parse({
        output: 'added.json',
        rounds: [{ round: 1, input: 'a', refuterInput: 'b', refutation: 'c', counts: { findings: 1 } }],
      }).rounds[0]?.counts,
    ).toEqual({ findings: 1, limits: 0 });
  });
});

describe('an added item', () => {
  it('has no lens sources, and is not also carried', () => {
    const [item] = readAdded(buildAddedRun()).items;

    expect(MergedItemSchema.safeParse(item).success).toBe(true);
    const severities = item?.severities.map((severity) => ({ ...severity, sources: ['top10/F01'] }));
    expect(MergedItemSchema.safeParse({ ...item, sources: ['top10/F01'], severities }).success).toBe(false);
    const carried = { finding: 'M01', lens: 'lenses/owasp-top-10.md', entry: 'A01', attackPath: 'a', fix: 'b' };
    expect(MergedItemSchema.safeParse({ ...item, carried }).error?.message).toContain('carried or added, not both');
  });
});

// region | Helpers

/** Reads and validates the run's `added.json`. */
function readAdded(runDir: string): ReturnType<typeof AddedFileSchema.parse> {
  return AddedFileSchema.parse(readJson(path.join(runDir, 'added.json')));
}

/** Reads a JSON file. */
function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// endregion | Helpers

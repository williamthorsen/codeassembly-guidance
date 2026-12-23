import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type CommandResult, runCli } from '../cli.ts';
import { MergedFileSchema } from '../merge-schemas.ts';
import { QueueFileSchema } from '../queue-schemas.ts';
import { readRunRecords, RECORDS_FILE } from '../records-file.ts';
import { RUN_RECORD_FILE } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildReportedRun } from '../test-utils/build-reported-run.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';

const NOW = new Date('2026-12-20T12:00:00.000Z');

/** The parts of `match-input.json` that the retest reads. */
const MatchInputSchema = z.looseObject({
  findings: z.array(z.looseObject({ finding: z.string(), evidence: z.looseObject({ locations: z.unknown() }) })),
});

describe('convert', () => {
  it("mints the report section's findings, with every observation, ruling, and advisory record", () => {
    const runDir = buildFinishedRun();
    const before = snapshotFiles(runDir);
    const out = path.join(makeScratchDir('security-converted-'), 'earlier-run');

    const result = convert(runDir, out);

    expect(result).toMatchObject({
      ok: true,
      out,
      observations: 3,
      advisory: { refutation: 3, recommendation: 1, challenge: 1 },
      rulings: { confirmed: 2, rejected: 1, consolidated: 0 },
      texts: 0,
      skipped: { 'untraced-flow': 3 },
      minted: [
        { finding: 'M01', observation: 'O01' },
        { finding: 'M03', observation: 'O03' },
      ],
    });
    expect(readdirSync(out)).toEqual([RECORDS_FILE]);
    expect(snapshotFiles(runDir)).toEqual(before);
    const types = readRunRecords(out).map(({ type }) => type);
    expect(types.filter((type) => type === 'observation')).toHaveLength(3);
    expect(types.at(0)).toBe('run');
    expect(types.at(-1)).toBe('seal');
    const rejected = readRunRecords(out).find(
      (stored) => stored.type === 'observation-ruling' && stored.observation === 'O02',
    );
    expect(rejected).toMatchObject({ ruling: { decision: 'rejected' }, by: { kind: 'person', name: 'Ada' } });

    expect(status(out)).toMatchObject({
      ok: true,
      sealed: true,
      findings: [
        { finding: 'M01', status: 'open', severity: { severity: 'medium', condition: null }, text: null },
        { finding: 'M03', status: 'open', severity: { severity: 'medium' }, text: null },
      ],
    });
  });

  it("keeps an absorbed row's locations on its absorber, and makes it neither a finding nor a rejection", () => {
    const runDir = buildFinishedRun();
    const root = makeScratchDir('security-converted-');
    const consolidations = writeJson(root, 'consolidations.json', {
      reviewer: 'Bo',
      consolidations: [{ row: 'M02', into: ['M01'], reason: 'The same missing guard.' }],
    });
    const out = path.join(root, 'earlier-run');

    expect(convert(runDir, out, '--consolidations', consolidations)).toMatchObject({
      ok: true,
      rulings: { confirmed: 2, rejected: 0, consolidated: 1 },
      minted: [{ finding: 'M01' }, { finding: 'M03' }],
    });

    const records = readRunRecords(out);
    expect(
      records.find((stored) => stored.type === 'observation-ruling' && stored.observation === 'O02'),
    ).toMatchObject({
      ruling: { decision: 'consolidated', into: ['O01'] },
      reason: 'The same missing guard.',
      by: { kind: 'person', name: 'Bo' },
    });
    const seal = records.find((stored) => stored.type === 'seal');
    const m01 = seal?.type === 'seal' ? seal.minted.find(({ finding }) => finding === 'M01') : undefined;
    const m02 = readItem(runDir, 'M02');
    expect(m01?.evidence.locations).toEqual(
      expect.arrayContaining([expect.objectContaining({ file: m02.file, startLine: m02.startLine })]),
    );
    expect(status(out)).toMatchObject({ findings: [{ finding: 'M01' }, { finding: 'M03' }] });
  });

  it("gives a finding its approved text, locations, weakness, and condition in place of the lenses'", () => {
    const runDir = buildFinishedRun();
    const root = makeScratchDir('security-converted-');
    const locations = [
      { file: 'app/auth/session.ts', startLine: 4, endLine: 6 },
      { file: 'app/auth/cookie.ts', startLine: 2, endLine: null },
    ];
    const weakness = { cwe: 'CWE-614', name: 'Sensitive Cookie Without Secure Attribute' };
    const texts = writeJson(root, 'finding-texts.json', {
      reviewer: 'Ada',
      texts: [
        {
          row: 'M01',
          title: 'Session cookies travel in clear text',
          description: 'An attacker on the network can take over a signed-in session.',
          attackPath: 'Read the cookie from an unencrypted request, then replay it.',
          fix: 'Mark the session cookie Secure.',
          locations,
          weakness,
          condition: 'when the site is served over HTTP',
        },
      ],
    });
    const out = path.join(root, 'earlier-run');

    expect(convert(runDir, out, '--finding-texts', texts)).toMatchObject({ ok: true, texts: 1 });

    expect(status(out)).toMatchObject({
      findings: [
        {
          finding: 'M01',
          severity: { severity: 'medium', condition: 'when the site is served over HTTP' },
          text: { title: 'Session cookies travel in clear text', locations, weakness },
        },
        { finding: 'M03', text: null },
      ],
    });
  });

  it('prints the schema of a consolidations file, and validates one', () => {
    const root = makeScratchDir('security-converted-');
    const file = writeJson(root, 'consolidations.json', {
      reviewer: 'Bo',
      consolidations: [{ row: 'M02', into: ['M02'], reason: 'The same flaw.' }],
    });

    expect(runCli(['schema', '--kind', 'consolidations'], buildContext(root))).toMatchObject({
      ok: true,
      kind: 'consolidations',
      schema: { type: 'object' },
    });
    expect(runCli(['validate', '--kind', 'consolidations', '--file', file], buildContext(root))).toMatchObject({
      ok: false,
      message: expect.stringContaining('cannot be consolidated into itself'),
    });
  });

  it('converts a disposition without `acceptedRecommendation`, or with a field that the current schema lacks', () => {
    const runDir = buildFinishedRun((record) => {
      for (const disposition of record.report.dispositions) {
        delete disposition['acceptedRecommendation'];
        disposition['recommended'] = 'confirmed';
      }
    });

    expect(convert(runDir, path.join(makeScratchDir('security-converted-'), 'earlier-run'))).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ['an unfinished run', (record: RawRunRecord) => Reflect.deleteProperty(record, 'report'), 'unfinished'],
    [
      'a brief 13 or 14 retest',
      (record: RawRunRecord) => Object.assign(record, { earlierRun: { path: '/old' } }),
      'brief 13 or 14 retest',
    ],
  ])('refuses %s, naming the reason', (_label, edit, message) => {
    const runDir = buildFinishedRun(edit);
    const before = snapshotFiles(runDir);

    expect(convert(runDir, path.join(makeScratchDir('security-converted-'), 'earlier-run'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
      message: expect.stringContaining(message),
    });
    expect(snapshotFiles(runDir)).toEqual(before);
  });

  it('refuses a run that already has records, and an `--out` that is not empty or is inside the run', () => {
    const runDir = buildFinishedRun();
    const root = makeScratchDir('security-converted-');
    const full = path.join(root, 'full');
    mkdirSync(full);
    writeFileSync(path.join(full, 'note.txt'), 'kept');

    expect(convert(runDir, full)).toMatchObject({ ok: false, message: expect.stringContaining('is not empty') });
    expect(convert(runDir, path.join(runDir, 'converted'))).toMatchObject({
      ok: false,
      message: expect.stringContaining('inside it'),
    });
    writeFileSync(path.join(runDir, RECORDS_FILE), '');
    expect(convert(runDir, path.join(root, 'earlier-run'))).toMatchObject({
      ok: false,
      error: 'invalid-args',
      message: expect.stringContaining('already has records'),
    });
  });

  it('refuses a ruling without a reviewer and an inconsistent consolidation before writing anything', () => {
    const unsigned = buildFinishedRun((record) => {
      const [first] = record.report.dispositions;
      if (first !== undefined) first.reviewer = ' ';
    });
    const root = makeScratchDir('security-converted-');
    const out = path.join(root, 'earlier-run');

    expect(convert(unsigned, out)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('M01'),
    });
    expect(existsSync(out)).toBe(false);

    const consolidations = writeJson(root, 'consolidations.json', {
      reviewer: 'Bo',
      consolidations: [{ row: 'M01', into: ['M03'], reason: 'The same flaw.' }],
    });
    expect(convert(buildFinishedRun(), out, '--consolidations', consolidations)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining('not rejected'),
    });
    expect(existsSync(out)).toBe(false);
  });

  it('removes `--out` when a step after the first write fails', () => {
    const runDir = buildFinishedRun((record) => {
      const m03 = record.report.dispositions.find(({ row }) => row === 'M03');
      if (m03 !== undefined) Object.assign(m03, { disposition: 'consolidated', into: ['M02'], severity: null });
    });
    const out = path.join(makeScratchDir('security-converted-'), 'earlier-run');

    expect(convert(runDir, out)).toMatchObject({ ok: false });
    expect(existsSync(out)).toBe(false);
  });
});

describe('a retest of a converted run', () => {
  it('follows up every location that the client holds, and seals without reading a run record of the converted run', () => {
    const root = makeScratchDir('security-converted-');
    const locations = [
      { file: 'app/auth/session.ts', startLine: 4, endLine: 6 },
      { file: 'app/auth/cookie.ts', startLine: 2, endLine: null },
    ];
    const texts = writeJson(root, 'finding-texts.json', {
      reviewer: 'Ada',
      texts: [{ ...buildTextEntry('M01'), locations }],
    });
    const predecessor = path.join(root, 'earlier-run');
    expect(convert(buildFinishedRun(), predecessor, '--finding-texts', texts)).toMatchObject({ ok: true });

    const files = { 'app/auth/session.ts': 'export {};\n' };
    const runDir = buildRun({
      files,
      predecessor,
      reports: {
        top10: buildLensReport({
          filesRead: Object.keys(files),
          findings: [buildFinding({ id: 'F01', file: 'app/auth/session.ts', startLine: 4, endLine: null })],
        }),
      },
    });
    expect(run('merge', runDir, '--brief', BRIEF_FILE)).toMatchObject({ ok: true });

    expect(run('match-input', runDir)).toMatchObject({ ok: true });
    const input = MatchInputSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'match-input.json'), 'utf8')));
    expect(input.findings.map(({ finding }) => finding)).toEqual(['M01', 'M03']);
    expect(input.findings[0]?.evidence.locations).toEqual(locations);
    const match = writeJson(runDir, 'match.json', {
      links: [{ item: 'M04', finding: 'M01', reason: 'The cookie still lacks Secure.' }],
      carried: [],
      outside: [{ finding: 'M03', reason: 'app/server.ts is outside the scope.' }],
    });
    expect(run('match', runDir, '--file', match, '--brief', BRIEF_FILE)).toMatchObject({ ok: true });

    writeJson(runDir, 'refutation.json', {
      items: [
        {
          item: 'M04',
          verdict: 'upheld',
          argument: 'The flag is missing.',
          fromMemory: false,
          likelihood: 2,
          impact: 2,
          condition: null,
        },
      ],
    });
    expect(run('queue', runDir, '--brief', BRIEF_FILE)).toMatchObject({ ok: true });
    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    const followUps = queue.rows.flatMap((row) => (row.type === 'follow-up' ? [row] : []));
    expect(followUps.map(({ id }) => id)).toEqual(['M01', 'M03']);
    expect(followUps[0]?.evidence.locations).toEqual(locations.map((position) => ({ ...position, sources: [] })));

    writeJson(runDir, 'dispositions.json', {
      reviewer: 'Ada',
      items: [{ row: 'M04', disposition: 'confirmed', reason: 'The flag is missing.' }],
      followUps: [
        { finding: 'M01', outcome: 'open', reason: 'The cookie still lacks Secure.' },
        { finding: 'M03', outcome: 'not-retested', reason: 'app/server.ts is outside the scope.' },
      ],
    });
    writeJson(runDir, 'finding-texts.json', { reviewer: 'Ada', texts: [buildTextEntry('M04')] });
    expect(run('rule', runDir)).toMatchObject({ ok: true });
    expect(run('seal', runDir)).toMatchObject({ ok: true, minted: [] });

    expect(existsSync(path.join(predecessor, RUN_RECORD_FILE))).toBe(false);
    expect(status(runDir)).toMatchObject({
      ok: true,
      sealed: true,
      findings: [
        { finding: 'M01', status: 'open', earlierSeverity: { severity: 'medium' } },
        { finding: 'M03', status: 'not-retested', severity: { severity: 'medium' } },
      ],
    });
  });
});

// region | Helpers

/** The parts of a run record that the tests edit. */
interface RawRunRecord {
  briefVersion: number;
  report: { dispositions: Array<Record<string, unknown> & { row: string; reviewer?: string }> };
}

/**
 * Builds `buildReportedRun`'s run as a run that predates the records, with a recommendation on M01 and on U01 and a
 * challenge on M01, and a second untraced-flow disposition, applying `edit` to its run record.
 */
function buildFinishedRun(edit: (record: RawRunRecord) => unknown = () => undefined): string {
  const runDir = buildReportedRun();
  rmSync(path.join(runDir, RECORDS_FILE));
  rmSync(path.join(runDir, 'records.lock'), { force: true });
  writeJson(runDir, 'recommendations.json', {
    items: [
      { row: 'M01', disposition: 'confirmed', reason: 'The cookie lacks Secure.' },
      { row: 'U01', disposition: 'confirmed', reason: 'The flow leaves the process.' },
    ],
  });
  mkdirSync(path.join(runDir, 'challenges'));
  writeJson(path.join(runDir, 'challenges'), 'challenge-01.json', {
    items: [
      { row: 'M01', verdict: 'agree', argument: 'The cookie lacks Secure.', evidence: ['app/auth/session.ts:4'] },
    ],
  });
  const file = path.join(runDir, RUN_RECORD_FILE);
  const record: RawRunRecord = JSON.parse(readFileSync(file, 'utf8'));
  record.briefVersion = 2;
  record.report.dispositions.push({
    row: 'U02',
    type: 'untraced-flow',
    disposition: 'rejected',
    severity: null,
    reason: 'The flow ends in the process.',
    reviewer: 'Ada',
    acceptedRecommendation: null,
  });
  edit(record);
  writeFileSync(file, JSON.stringify(record));
  return runDir;
}

/** Builds an entry of `finding-texts.json` for the row. */
function buildTextEntry(row: string): Record<string, unknown> {
  return {
    row,
    title: `${row} for the client`,
    description: `${row}: an attacker on the network can take over a signed-in session.`,
    attackPath: `${row}: read the cookie from an unencrypted request, then replay it.`,
    fix: `${row}: mark the session cookie Secure.`,
    weakness: { cwe: 'CWE-614', name: 'Sensitive Cookie in HTTPS Session Without Secure Attribute' },
  };
}

/** Runs `convert` on the run into `out`, with `extra` flags. */
function convert(runDir: string, out: string, ...extra: string[]): CommandResult {
  const context = { ...buildContext('/nowhere'), now: () => NOW };
  return runCli(['convert', '--run-dir', runDir, '--out', out, '--brief', BRIEF_FILE, ...extra], context);
}

/** Reads the merged item of `id` from the run's `merged.json`. */
function readItem(runDir: string, id: string): { file: string; startLine: number } {
  const merged = MergedFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'merged.json'), 'utf8')));
  const item = merged.items.find((candidate) => candidate.id === id);
  if (item === undefined) throw new Error(`merged.json has no ${id}`);
  return item;
}

/** Maps each file under `directory` to its text. */
function snapshotFiles(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name);
        return [path.relative(directory, file), readFileSync(file, 'utf8')];
      }),
  );
}

/** Runs a command on the run, with `extra` flags. */
function run(command: string, runDir: string, ...extra: string[]): CommandResult {
  return runCli([command, '--run-dir', runDir, ...extra], { ...buildContext('/nowhere'), now: () => NOW });
}

/** Runs `status` on the run. */
function status(runDir: string): CommandResult {
  return runCli(['status', '--run-dir', runDir], buildContext('/nowhere'));
}

/** Writes `value` as JSON to `name` in `directory`, and returns the file's path. */
function writeJson(directory: string, name: string, value: unknown): string {
  const file = path.join(directory, name);
  writeFileSync(file, JSON.stringify(value));
  return file;
}

// endregion | Helpers

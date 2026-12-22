import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { JOURNAL_FILE } from '../journal.ts';
import { JournalEntrySchema } from '../journal-schemas.ts';
import { type MergedFile, MergedFileSchema } from '../merge-schemas.ts';
import { QueueFileSchema } from '../queue-schemas.ts';
import { readRunRecords } from '../records-file.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFinding, buildLensReport } from '../test-utils/build-lens-report.ts';
import {
  buildMatchRetest,
  CARRIED_M02,
  CARRYING_MATCH,
  LINK_M01,
  LINK_M02,
  MATCH_FILES,
  OUTSIDE_M03,
} from '../test-utils/build-match-retest.ts';
import { writeRecommendations } from '../test-utils/build-recommended-run.ts';
import { buildRecordChain } from '../test-utils/build-record-chain.ts';
import { buildFollowUp, buildObservation, buildRuling } from '../test-utils/build-records.ts';
import { buildRun } from '../test-utils/build-run.ts';
import { BRIEF_FILE } from '../test-utils/library-content.ts';
import { recordBrief } from '../test-utils/record-brief.ts';

/** The parts of `match-input.json` that the location tests read. */
const MatchInputSchema = z.looseObject({
  findings: z.array(
    z.looseObject({ finding: z.string(), inExport: z.boolean(), evidence: z.looseObject({ locations: z.unknown() }) }),
  ),
});

describe('match-input', () => {
  it("lists every chain finding with its evidence and whether its file is exported, and the run's items", () => {
    const runDir = buildMatchRetest();

    const result = run('match-input', runDir);

    expect(result).toMatchObject({ ok: true, output: 'match-input.json' });
    const input: unknown = JSON.parse(readFileSync(path.join(runDir, 'match-input.json'), 'utf8'));
    expect(input).toMatchObject({
      commit: 'a'.repeat(40),
      items: [
        { id: 'M06', file: 'app/db.ts', startLine: 3, attackPath: expect.any(String), fix: expect.any(String) },
        { id: 'M07', file: 'app/server.ts', startLine: 10 },
      ],
      findings: [
        { finding: 'M01', status: 'fixed', severity: null, inExport: true, evidence: { observation: 'O05' } },
        { finding: 'M02', status: 'not-retested', inExport: true, evidence: { observation: 'O02', file: 'app/db.ts' } },
        { finding: 'M03', status: 'not-retested', inExport: false, evidence: { file: 'app/gone.ts' } },
        { finding: 'M04', status: 'duplicate-of', duplicateOf: 'M02' },
      ],
    });
    expect(readRunRecord(runDir).matchInput).toEqual({ output: 'match-input.json' });
  });

  it('gives an earlier finding the locations of the observations consolidated into the one that its follow-up cites', () => {
    const [, predecessor] = buildRecordChain(makeScratchDir('security-chain-'), [
      {
        records: [
          buildObservation({ observation: 'O01', file: 'app/server.ts', startLine: 10, endLine: 12 }),
          buildRuling({ observation: 'O01' }),
        ],
        minted: [{ finding: 'M01', observation: 'O01' }],
      },
      {
        records: [
          buildObservation({ observation: 'O05', file: 'app/server.ts', startLine: 10, endLine: 12 }),
          buildObservation({ observation: 'O06', file: 'app/db.ts', startLine: 3, endLine: null }),
          buildRuling({ observation: 'O05' }),
          buildRuling({ observation: 'O06', ruling: { decision: 'consolidated', into: ['O05'] } }),
          buildFollowUp({ finding: 'M01', outcome: 'open', observation: 'O05' }),
        ],
        minted: [],
      },
    ]);
    if (predecessor === undefined) throw new Error('the chain fixture has no second run');
    const runDir = buildRun({
      files: MATCH_FILES,
      predecessor,
      reports: { top10: buildLensReport({ filesRead: Object.keys(MATCH_FILES), findings: [buildFinding()] }) },
    });
    run('merge', runDir, '--brief', BRIEF_FILE);

    expect(run('match-input', runDir)).toMatchObject({ ok: true });

    const input = MatchInputSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'match-input.json'), 'utf8')));
    expect(input.findings[0]?.evidence.locations).toEqual([
      { file: 'app/server.ts', startLine: 10, endLine: 12 },
      { file: 'app/db.ts', startLine: 3, endLine: null },
    ]);
  });

  it('is refused before the merge, so that a lens never reads the earlier findings', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport() } });

    expect(run('match-input', runDir)).toMatchObject({ ok: false, error: 'missing-merge' });
  });

  it('is refused in a run that follows no predecessor', () => {
    const runDir = buildRun({ reports: { top10: buildLensReport({ findings: [buildFinding()] }) } });
    run('merge', runDir, '--brief', BRIEF_FILE);

    expect(run('match-input', runDir)).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

describe('match', () => {
  it('links, carries, and lists as outside, appending the carried item, its observation, and the match records', () => {
    const runDir = buildMatchRetest();
    run('match-input', runDir);

    const result = runMatch(runDir, CARRYING_MATCH);

    expect(result).toEqual({
      ok: true,
      output: 'match.json',
      counts: { links: 1, carried: 1, outside: 1 },
      carried: [{ finding: 'M02', id: 'M08' }],
    });
    const merged = readMerged(runDir);
    expect(merged.items.map(({ id }) => id)).toEqual(['M06', 'M07', 'M08']);
    expect(merged.items[2]).toMatchObject({
      sources: [],
      severities: [{ likelihood: 3, impact: 3, severity: 'critical', sources: [] }],
      carried: { finding: 'M02', lens: 'lenses/owasp-top-10.md', entry: 'A05' },
    });
    const appended = readRunRecords(runDir).filter(({ type }) => type === 'match' || type === 'observation');
    expect(appended.slice(-3)).toMatchObject([
      { type: 'observation', observation: 'O08', carriedFrom: 'M02', sources: [], references: expect.any(Array) },
      { type: 'match', kind: 'link', finding: 'M01', observation: 'O07' },
      { type: 'match', kind: 'outside-export', finding: 'M03', observation: null },
    ]);
    expect(readRunRecord(runDir).match).toEqual({ output: 'match.json', counts: { links: 1, carried: 1, outside: 1 } });
    expect(readJournalTypes(runDir)).toEqual(
      expect.arrayContaining([
        ['finding-carried', ['M02', 'M08']],
        ['finding-linked', ['M01', 'M07']],
        ['finding-outside-export', ['M03']],
      ]),
    );
  });

  it('sends a carried item through the refuter, the recommendations, the challenge, and the severity rule', () => {
    const runDir = buildMatchRetest();
    runMatch(runDir, CARRYING_MATCH);

    const refuterInput = run('refuter-input', runDir);
    expect(refuterInput).toMatchObject({ ok: true, items: [{ id: 'M06' }, { id: 'M07' }, { id: 'M08' }] });
    const upheld = (item: string) => ({
      item,
      verdict: 'upheld',
      argument: 'It holds.',
      fromMemory: false,
      likelihood: 3,
      impact: 3,
      condition: null,
    });
    writeFileSync(path.join(runDir, 'refutation.json'), JSON.stringify({ items: ['M06', 'M07', 'M08'].map(upheld) }));
    writeRecommendations(
      runDir,
      ['M06', 'M07', 'M08'].map((row) => ({ row, disposition: 'confirmed', reason: 'The flaw holds.' })),
    );
    expect(run('queue', runDir, '--brief', BRIEF_FILE)).toMatchObject({ ok: true });
    const queue = QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
    const row = queue.rows.find(({ id }) => id === 'M08');
    expect(row).toMatchObject({
      type: 'finding',
      recommendation: { disposition: 'confirmed' },
      ruling: { needed: true, reasons: expect.arrayContaining(['severity']) },
    });

    expect(run('challenge-input', runDir)).toMatchObject({ ok: true });
    const batch: unknown = JSON.parse(readFileSync(path.join(runDir, 'challenges/batch-01.json'), 'utf8'));
    expect(batch).toMatchObject({ rows: expect.arrayContaining([expect.objectContaining({ row: 'M08' })]) });
  });

  it('refuses refuter-input in a retest until the run has matched', () => {
    const runDir = buildMatchRetest();

    expect(run('refuter-input', runDir)).toMatchObject({ ok: false, error: 'missing-match' });
  });

  it.each([
    ['leaves an unresolved finding uncovered', { links: [LINK_M01], carried: [], outside: [OUTSIDE_M03] }, 'M02'],
    [
      'covers one finding twice',
      {
        links: [LINK_M01, { item: 'M06', finding: 'M02', reason: 'The same query.' }],
        carried: [CARRIED_M02],
        outside: [OUTSIDE_M03],
      },
      'M02 appears twice',
    ],
    [
      'carries a resolved finding',
      {
        links: [LINK_M02],
        carried: [{ ...CARRIED_M02, finding: 'M01', file: 'app/server.ts' }],
        outside: [OUTSIDE_M03],
      },
      'M01 is fixed',
    ],
    [
      'links a duplicate',
      {
        links: [LINK_M01, LINK_M02, { item: 'M06', finding: 'M04', reason: 'The same query.' }],
        carried: [],
        outside: [OUTSIDE_M03],
      },
      'M04 is a duplicate',
    ],
    [
      'names an unknown item',
      {
        links: [LINK_M01, { item: 'M09', finding: 'M02', reason: 'The same query.' }],
        carried: [],
        outside: [OUTSIDE_M03],
      },
      'M09',
    ],
    [
      'names an unknown finding',
      {
        links: [LINK_M01, LINK_M02, { item: 'M06', finding: 'M99', reason: 'The same query.' }],
        carried: [],
        outside: [OUTSIDE_M03],
      },
      'M99',
    ],
    [
      'lists as outside a finding whose file is in the export',
      { links: [LINK_M01], carried: [], outside: [OUTSIDE_M03, { finding: 'M02', reason: 'Gone.' }] },
      'M02 is in the export',
    ],
    [
      'carries a flaw at a file outside the export',
      { links: [LINK_M01, LINK_M02], carried: [{ ...CARRIED_M02, finding: 'M03', file: 'app/gone.ts' }], outside: [] },
      'not in the export',
    ],
    [
      'carries a flaw with a location outside the export',
      {
        links: [LINK_M01, LINK_M02],
        carried: [
          {
            ...CARRIED_M02,
            finding: 'M03',
            locations: [
              { file: 'app/db.ts', startLine: 3, endLine: null },
              { file: 'app/gone.ts', startLine: 1, endLine: null },
            ],
          },
        ],
        outside: [],
      },
      'carried at app/gone.ts, which is not in the export',
    ],
    [
      'names an entry absent from its lens',
      { links: [LINK_M01], carried: [{ ...CARRIED_M02, entry: 'A99' }], outside: [OUTSIDE_M03] },
      'has no entry A99',
    ],
  ])('refuses a file that %s, and writes nothing', (_label, match, message) => {
    const runDir = buildMatchRetest();
    const records = readFileSync(path.join(runDir, 'records.jsonl'), 'utf8');
    const merged = readFileSync(path.join(runDir, 'merged.json'), 'utf8');

    expect(runMatch(runDir, match)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: expect.stringContaining(message),
    });
    expect(readFileSync(path.join(runDir, 'records.jsonl'), 'utf8')).toBe(records);
    expect(readFileSync(path.join(runDir, 'merged.json'), 'utf8')).toBe(merged);
    expect(readRunRecord(runDir).match).toBeUndefined();
  });

  it('carries every location that the match file gives into the item and its observation', () => {
    const runDir = buildMatchRetest();
    const positions = [
      { file: 'app/db.ts', startLine: 3, endLine: null },
      { file: 'app/server.ts', startLine: 20, endLine: 22 },
    ];
    const carried = { ...CARRIED_M02, locations: positions };

    expect(runMatch(runDir, { ...CARRYING_MATCH, carried: [carried] })).toMatchObject({ ok: true });

    const locations = positions.map((position) => ({ ...position, sources: [] }));
    expect(readMerged(runDir).items.find(({ id }) => id === 'M08')?.locations).toEqual(locations);
    const observation = readRunRecords(runDir).find(
      (record) => record.type === 'observation' && record.observation === 'O08',
    );
    expect(observation).toMatchObject({ carriedFrom: 'M02', locations });
  });

  it('counts a finding with one location in the export as in it, so that it is not outside', () => {
    const runDir = buildMatchRetest({
      m03Locations: [
        { file: 'app/gone.ts', startLine: 1, endLine: null, sources: [] },
        { file: 'app/server.ts', startLine: 30, endLine: null, sources: [] },
      ],
    });

    run('match-input', runDir);
    const input = MatchInputSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'match-input.json'), 'utf8')));
    const m03 = input.findings.find(({ finding }) => finding === 'M03');
    expect(m03).toMatchObject({ inExport: true });
    expect(m03?.evidence.locations).toEqual([
      { file: 'app/gone.ts', startLine: 1, endLine: null },
      { file: 'app/server.ts', startLine: 30, endLine: null },
    ]);
    expect(runMatch(runDir, CARRYING_MATCH)).toMatchObject({
      ok: false,
      message: expect.stringContaining('M03 is in the export'),
    });
  });

  it('gives a finding the locations that the client was given, and decides whether it is in the export by them', () => {
    const runDir = buildMatchRetest({
      approved: { M03: { locations: [{ file: 'app/server.ts', startLine: 30, endLine: null }] } },
    });

    run('match-input', runDir);
    const input = MatchInputSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'match-input.json'), 'utf8')));
    expect(input.findings.find(({ finding }) => finding === 'M03')).toMatchObject({
      inExport: true,
      evidence: {
        file: 'app/server.ts',
        startLine: 30,
        endLine: null,
        locations: [{ file: 'app/server.ts', startLine: 30, endLine: null }],
      },
    });
    expect(input.findings.find(({ finding }) => finding === 'M02')?.evidence.locations).toEqual([
      { file: 'app/db.ts', startLine: 3, endLine: null },
    ]);
  });

  it('reads the lens files beside the brief that the run record records', () => {
    const runDir = buildMatchRetest();
    run('match-input', runDir);
    recordBrief(runDir);
    const file = path.join(runDir, 'match.json');
    writeFileSync(file, JSON.stringify(CARRYING_MATCH));

    expect(run('match', runDir, '--file', file)).toMatchObject({ ok: true, counts: { carried: 1 } });
  });

  it('is refused a second time and after refuter-input', () => {
    const runDir = buildMatchRetest();
    runMatch(runDir, CARRYING_MATCH);

    expect(runMatch(runDir, CARRYING_MATCH)).toMatchObject({ ok: false, error: 'invalid-args' });

    const other = buildMatchRetest();
    updateRunRecord(other, (record) => ({ ...record, refuterInput: { output: 'refuter-input.json' } }));
    expect(runMatch(other, CARRYING_MATCH)).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('is refused before the merge and in a run that follows no predecessor', () => {
    expect(runMatch(buildRun({ reports: { top10: buildLensReport() } }), CARRYING_MATCH)).toMatchObject({
      ok: false,
      error: 'missing-merge',
    });
    const firstReview = buildRun({ reports: { top10: buildLensReport({ findings: [buildFinding()] }) } });
    run('merge', firstReview, '--brief', BRIEF_FILE);
    expect(runMatch(firstReview, CARRYING_MATCH)).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Writes `match` as the run's `match.json` and runs `match` on it. */
function runMatch(runDir: string, match: unknown): ReturnType<typeof runCli> {
  const file = path.join(runDir, 'match.json');
  writeFileSync(file, JSON.stringify(match));
  return run('match', runDir, '--file', file, '--brief', BRIEF_FILE);
}

/** Reads and validates the run's `merged.json`. */
function readMerged(runDir: string): MergedFile {
  return MergedFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'merged.json'), 'utf8')));
}

/** Returns the type and subjects of each journal entry. */
function readJournalTypes(runDir: string): Array<[string, unknown]> {
  return readFileSync(path.join(runDir, JOURNAL_FILE), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const entry = JournalEntrySchema.parse(JSON.parse(line));
      return [entry.type, entry.subjects];
    });
}

/** Runs a helper command against the run directory. */
function run(command: string, runDir: string, ...flags: string[]): ReturnType<typeof runCli> {
  return runCli([command, '--run-dir', runDir, ...flags], buildContext('/nowhere'));
}

// endregion | Helpers

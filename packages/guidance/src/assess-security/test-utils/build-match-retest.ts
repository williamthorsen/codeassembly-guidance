import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import type { Location, Position, Weakness } from '../input-schemas.ts';
import { type QueueFile, QueueFileSchema } from '../queue-schemas.ts';
import { buildContext } from './build-context.ts';
import { buildFinding, buildLensReport } from './build-lens-report.ts';
import { writeRecommendations } from './build-recommended-run.ts';
import { buildRecordChain } from './build-record-chain.ts';
import { buildFindingText, buildFollowUp, buildObservation, buildRuling } from './build-records.ts';
import { buildRun } from './build-run.ts';
import { BRIEF_FILE } from './library-content.ts';

/** The files of the retest's export: `app/gone.ts`, where M03's flaw was, is no longer exported. */
export const MATCH_FILES = { 'app/db.ts': 'export {};\n', 'app/server.ts': 'export {};\n' };

/** The link of the fixed finding M01 to M07, a possible regression. */
export const LINK_M01 = { item: 'M07', finding: 'M01', reason: 'The owner check is missing again.' };

/** The link of M02 to M06. */
export const LINK_M02 = { item: 'M06', finding: 'M02', reason: 'The same unparameterized query.' };

/** M03, whose file the retest does not export. */
export const OUTSIDE_M03 = { finding: 'M03', reason: 'app/gone.ts was deleted.' };

/** M02, carried as a critical observation against the current code. */
export const CARRIED_M02 = {
  finding: 'M02',
  label: 'OWASP Top 10:2025 A05',
  lens: 'lenses/owasp-top-10.md',
  entry: 'A05',
  file: 'app/db.ts',
  startLine: 3,
  endLine: null,
  flaw: 'The query concatenates the search term.',
  attackPath: 'A user submits a crafted term.',
  fix: 'Bind the term as a parameter.',
  likelihood: 3,
  impact: 3,
  condition: null,
  reason: 'No lens reported the query, and it is unchanged.',
};

/** The locations and the weakness that the client was given for M03, outside the retest's export. */
export const M03_APPROVED = {
  locations: [
    { file: 'app/gone.ts', startLine: 2, endLine: 4 },
    { file: 'app/legacy.ts', startLine: 8, endLine: null },
  ],
  weakness: { cwe: 'CWE-89', name: 'SQL Injection' },
};

/** A match that links M01, carries M02, and lists M03 as outside the export. */
export const CARRYING_MATCH = { links: [LINK_M01], carried: [CARRIED_M02], outside: [OUTSIDE_M03] };

/** Builds the entry of `finding-texts.json` that `buildSealedRetest` approves for a finding row. */
export function buildFindingTextEntry(row: string): Record<
  'attackPath' | 'description' | 'fix' | 'row' | 'title',
  string
> & {
  weakness: Weakness;
} {
  return {
    row,
    title: `${row} for the client`,
    description: `${row}: an attacker can reach data that belongs to another user.`,
    attackPath: `${row}: send the crafted request that the finding describes.`,
    fix: `${row}: apply the fix that the finding describes.`,
    weakness: { cwe: 'CWE-89', name: 'SQL Injection' },
  };
}

/**
 * Builds a chain of two sealed runs and a retest that follows them, merged into M06 at `app/db.ts:3` and M07 at
 * `app/server.ts:10`. The chain's findings at the retest are M01 `fixed` (server.ts:10), M02 `not-retested`
 * (db.ts:3), M03 `not-retested` (gone.ts:1, outside the export), and M04 a duplicate of M02, each with the text that
 * `buildFindingTextEntry` approves for it unless `earlierTexts` is false. With `m03Locations`, M03's observation
 * records those locations, and with `approved`, the text of each finding that it names states those approved locations
 * and that weakness. Returns the retest's run directory.
 */
export function buildMatchRetest(
  options: {
    earlierTexts?: boolean;
    m03Locations?: Location[];
    approved?: Partial<Record<string, { locations?: Position[]; weakness?: Weakness | undefined }>>;
  } = {},
): string {
  const { earlierTexts = true } = options;
  const [, predecessor] = buildRecordChain(makeScratchDir('security-chain-'), [
    {
      records: [
        buildObservation({ observation: 'O01', file: 'app/server.ts', startLine: 10, endLine: 12 }),
        buildObservation({ observation: 'O02', file: 'app/db.ts', startLine: 3, endLine: null }),
        buildObservation({
          observation: 'O03',
          file: 'app/gone.ts',
          startLine: 1,
          endLine: null,
          ...(options.m03Locations !== undefined && { locations: options.m03Locations }),
        }),
        buildObservation({ observation: 'O04', file: 'app/db.ts', startLine: 3, endLine: null }),
        ...['O01', 'O02', 'O03', 'O04'].map((observation) => buildRuling({ observation })),
        ...(earlierTexts ? ['O01', 'O02', 'O03', 'O04'] : []).map((observation) => {
          const { row: _row, ...text } = buildFindingTextEntry(`M${observation.slice(1)}`);
          const approved = options.approved?.[`M${observation.slice(1)}`];
          return buildFindingText({ observation, ...text, ...approved });
        }),
      ],
      minted: [
        { finding: 'M01', observation: 'O01' },
        { finding: 'M02', observation: 'O02' },
        { finding: 'M03', observation: 'O03' },
        { finding: 'M04', observation: 'O04' },
      ],
    },
    {
      records: [
        buildObservation({ observation: 'O05', file: 'app/server.ts', startLine: 10, endLine: 12 }),
        buildRuling({ observation: 'O05', ruling: { decision: 'rejected' } }),
        buildFollowUp({ finding: 'M01', outcome: 'fixed', observation: 'O05' }),
        buildFollowUp({ finding: 'M02', outcome: 'not-retested', observation: null }),
        buildFollowUp({ finding: 'M03', outcome: 'not-retested', observation: null }),
        buildFollowUp({ finding: 'M04', outcome: 'duplicate-of', observation: null, duplicateOf: 'M02' }),
      ],
      minted: [],
    },
  ]);
  if (predecessor === undefined) throw new Error('the chain fixture has no second run');
  const runDir = buildRun({
    files: MATCH_FILES,
    predecessor,
    reports: {
      top10: buildLensReport({
        filesRead: Object.keys(MATCH_FILES),
        findings: [
          buildFinding({ id: 'F01' }),
          buildFinding({ id: 'F02', entry: 'A05', file: 'app/db.ts', startLine: 3, endLine: null, impact: 2 }),
        ],
      }),
    },
  });
  const merged = runCli(['merge', '--brief', BRIEF_FILE, '--run-dir', runDir], buildContext('/nowhere'));
  if (!merged.ok) throw new Error(`the retest fixture did not merge: ${merged.message}`);
  return runDir;
}

/** The recommendation that confirms each of the retest's items. */
export const CONFIRMING_RECOMMENDATIONS = ['M06', 'M07', 'M08'].map((row) => ({
  row,
  disposition: 'confirmed',
  reason: 'The flaw holds.',
}));

/**
 * Builds `buildMatchRetest`'s retest, passing it `retest`, matches it by `match`, by default `CARRYING_MATCH`, which
 * carries M02 into M08, and queues it with a refutation that upholds every item at 3×3 and `recommendations`, which by
 * default confirm each item. Returns the run directory.
 */
export function buildQueuedRetest({
  recommendations = CONFIRMING_RECOMMENDATIONS,
  match = CARRYING_MATCH,
  retest = {},
}: {
  recommendations?: ReadonlyArray<Record<string, unknown>>;
  match?: Record<string, unknown>;
  retest?: Parameters<typeof buildMatchRetest>[0];
} = {}): string {
  const runDir = buildMatchRetest(retest);
  const file = path.join(runDir, 'match.json');
  writeFileSync(file, JSON.stringify(match));
  const context = buildContext('/nowhere');
  const matched = runCli(['match', '--run-dir', runDir, '--file', file, '--brief', BRIEF_FILE], context);
  if (!matched.ok) throw new Error(`the retest fixture did not match: ${matched.message}`);
  const items = ['M06', 'M07', 'M08'];
  const refutation = items.map((item) => ({
    item,
    verdict: 'upheld',
    argument: 'The flaw holds.',
    fromMemory: false,
    likelihood: 3,
    impact: 3,
    condition: null,
  }));
  writeFileSync(path.join(runDir, 'refutation.json'), JSON.stringify({ items: refutation }));
  writeRecommendations(runDir, recommendations);
  requeue(runDir);
  return runDir;
}

/**
 * The reviewer's rulings that leave every followed-up finding unresolved: Each item is confirmed, so that M01 regresses
 * through its link to M07, M02 stays open through its carried observation M08, and M06 is new; M03 is not retested.
 */
export const OPEN_RULINGS: RetestRulings = {
  items: ['M06', 'M07', 'M08'].map((row) => ({ row, disposition: 'confirmed', reason: 'It holds.' })),
  followUps: [
    { finding: 'M01', outcome: 'open', reason: 'The owner check is missing again.' },
    { finding: 'M02', outcome: 'open', reason: 'The query is unchanged.' },
    { finding: 'M03', outcome: 'not-retested', reason: 'app/gone.ts was deleted.' },
  ],
};

/** The reviewer's rulings that reject the linked and the carried observation, so that M01 and M02 are fixed. */
export const FIXED_RULINGS: RetestRulings = {
  items: [
    { row: 'M06', disposition: 'confirmed', reason: 'It holds.' },
    { row: 'M07', disposition: 'rejected', reason: 'The handler checks the owner.' },
    { row: 'M08', disposition: 'rejected', reason: 'The query binds its parameter.' },
  ],
  followUps: [
    { finding: 'M01', outcome: 'fixed', reason: 'The owner check is still in place.' },
    { finding: 'M02', outcome: 'fixed', reason: 'The query binds its parameter.' },
    { finding: 'M03', outcome: 'not-retested', reason: 'app/gone.ts was deleted.' },
  ],
};

/**
 * Builds `buildQueuedRetest`'s retest, passing `options` to `buildMatchRetest`, records `rulings` as the reviewer's
 * dispositions and follow-ups, with a finding text titled `{row} for the client` for each confirmed or changed row,
 * and seals it. Returns the run directory.
 */
export function buildSealedRetest(
  rulings: RetestRulings = OPEN_RULINGS,
  options: Parameters<typeof buildMatchRetest>[0] = {},
): string {
  const runDir = buildQueuedRetest({ retest: options });
  writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', ...rulings }));
  const texts = rulings.items
    .filter(({ disposition }) => disposition === 'confirmed' || disposition === 'changed')
    .map(({ row }) => buildFindingTextEntry(String(row)));
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
  const context = buildContext('/nowhere');
  for (const command of ['rule', 'seal']) {
    const result = runCli([command, '--run-dir', runDir], context);
    if (!result.ok) throw new Error(`the retest fixture did not ${command}: ${result.message}`);
  }
  return runDir;
}

/** Writes the run's queue again from its current state, and returns the queue. */
export function requeue(runDir: string): QueueFile {
  const queued = runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE], buildContext('/nowhere'));
  if (!queued.ok) throw new Error(`the retest fixture did not queue: ${queued.message}`);
  return QueueFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'queue.json'), 'utf8')));
}

/** The dispositions, the follow-ups, and the acceptances of a retest's `dispositions.json`. */
interface RetestRulings {
  items: ReadonlyArray<Record<string, unknown>>;
  followUps: ReadonlyArray<Record<string, unknown>>;
  acceptances?: ReadonlyArray<Record<string, unknown>>;
}

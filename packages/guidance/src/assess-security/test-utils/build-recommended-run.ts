import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { runCli } from '../cli.ts';
import { buildContext } from './build-context.ts';
import { buildReviewedRun } from './build-reviewed-run.ts';
import { BRIEF_FILE } from './library-content.ts';

/** The flags with which `buildRecommendedRun` runs `queue` on its rehearsal. */
export const RECOMMENDED_RUN_QUEUE_FLAGS = [
  '--sensitive',
  'app/auth/',
  '--unread-reason',
  'scripts=Build scripts were out of time.',
];

/** The recommendation that `buildRecommendedRun` writes for each finding row of `buildReviewedRun`'s queue. */
export const FINDING_RECOMMENDATIONS = [
  { row: 'M01', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
  { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
  {
    row: 'M03',
    disposition: 'changed',
    likelihood: 2,
    impact: 3,
    condition: 'when the victim is an admin',
    reason: 'Admins only.',
  },
];

/**
 * Writes `buildReviewedRun`'s rehearsal with a recommendation for each finding row, and runs `queue` on it, so that
 * `queue.json` contains the recommendations that `challenge-input` reads.
 */
export function buildRecommendedRun(): string {
  const runDir = buildReviewedRun();
  writeRecommendations(runDir, FINDING_RECOMMENDATIONS);
  runCli(
    ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
    buildContext('/nowhere'),
  );
  return runDir;
}

/** Writes `recommendations.json` into the run directory with the given entries and reading notes. */
export function writeRecommendations(
  runDir: string,
  items: ReadonlyArray<Record<string, unknown>>,
  reading?: ReadonlyArray<Record<string, unknown>>,
): void {
  writeFileSync(path.join(runDir, 'recommendations.json'), JSON.stringify({ items, reading }));
}

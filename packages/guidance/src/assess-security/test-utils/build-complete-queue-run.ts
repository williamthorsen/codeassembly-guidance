import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { runCli } from '../cli.ts';
import { buildContext } from './build-context.ts';
import { buildRecommendedRun, RECOMMENDED_RUN_QUEUE_FLAGS } from './build-recommended-run.ts';
import { BRIEF_FILE } from './library-content.ts';

/** The challenge that `buildCompleteQueueRun` writes: M02's challenger disagrees, and the others agree. */
export const COMPLETE_QUEUE_CHALLENGES = [
  { row: 'M01', verdict: 'agree', argument: 'The recommendation holds.', evidence: ['app/db.ts:3'] },
  {
    row: 'M02',
    verdict: 'disagree',
    disposition: 'confirmed',
    argument: 'The query is concatenated.',
    evidence: ['app/db.ts:3'],
  },
  { row: 'M03', verdict: 'agree', argument: 'The recommendation holds.', evidence: ['app/db.ts:3'] },
];

/** The reading guide that `buildCompleteQueueRun` writes for the run's one sensitive file. */
export const COMPLETE_QUEUE_GUIDES = [
  {
    file: 'app/auth/session.ts',
    purpose: 'Issues the session cookie.',
    decisions: [{ startLine: 1, endLine: 1, why: 'Sets the cookie flags.' }],
    reliedOnBy: [{ startLine: 1, endLine: 1, check: 'The session lookup.', items: ['M03'] }],
  },
];

/**
 * Writes `buildRecommendedRun`'s rehearsal through every stage 5 step, with a challenge and a reading guide, and runs
 * `queue` on it, so that `queue.json` contains every kind of row and every optional field.
 */
export function buildCompleteQueueRun(): string {
  const context = buildContext('/nowhere');
  const runDir = buildRecommendedRun();
  runCli(['challenge-input', '--run-dir', runDir], context);
  writeFileSync(
    path.join(runDir, 'challenges', 'challenge-01.json'),
    JSON.stringify({ items: COMPLETE_QUEUE_CHALLENGES }),
  );
  runCli(['reading-guide-input', '--run-dir', runDir], context);
  writeFileSync(path.join(runDir, 'reading-guides', 'guide-01.json'), JSON.stringify({ files: COMPLETE_QUEUE_GUIDES }));
  const result = runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS], context);
  if (!result.ok) throw new Error(`queue failed: ${result.message}`);
  return runDir;
}

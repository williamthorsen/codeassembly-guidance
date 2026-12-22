import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { runCli } from '../cli.ts';
import { buildCompleteQueueRun } from './build-complete-queue-run.ts';
import { buildContext } from './build-context.ts';
import { FINDING_RECOMMENDATIONS, RECOMMENDED_RUN_QUEUE_FLAGS, writeRecommendations } from './build-recommended-run.ts';
import { BRIEF_FILE } from './library-content.ts';

/** The reviewer who adds findings in the fixtures. */
export const ADDING_REVIEWER = 'Ada Reviewer';

/** A finding that the reviewer adds: an access-control flaw in `app/db.ts`, which no lens reported. */
export const ADDED_FINDING = {
  label: 'OWASP Top 10:2025 A01',
  lens: 'lenses/owasp-top-10.md',
  entry: 'A01',
  file: 'app/db.ts',
  startLine: 2,
  endLine: 4,
  flaw: 'The export endpoint returns every tenant.',
  attackPath: 'A signed-in user requests the export of another tenant.',
  fix: "Filter the export by the caller's tenant.",
  likelihood: 2,
  impact: 3,
  condition: null,
  reason: 'Found while reading the sensitive export code.',
};

/** A limit that the reviewer records while reading the sensitive-code row C01, with a question for the client. */
export const ADDED_LIMIT = {
  subject: 'The session lifetime that production sets',
  reason: 'The value is set in infrastructure code outside the scope.',
  row: 'C01',
  question: 'What session lifetime does production configure?',
};

/** The upheld refutation of one added item. */
export function buildAddedRefutation(item: string): Record<string, unknown> {
  return {
    item,
    verdict: 'upheld',
    argument: 'The query has no tenant filter.',
    fromMemory: false,
    likelihood: 2,
    impact: 3,
    condition: null,
  };
}

/**
 * Builds `buildCompleteQueueRun`'s run, whose lens items are M01 to M03, and adds `ADDED_FINDING` as M04 in round 1.
 * With `refuted`, it also writes the round's refutation and a recommendation for M04, and runs `queue` again.
 */
export function buildAddedRun(options: { refuted?: boolean } = {}): string {
  const runDir = buildCompleteQueueRun();
  const result = runAdd(runDir, { reviewer: ADDING_REVIEWER, findings: [ADDED_FINDING] });
  if (!result.ok) throw new Error(`add failed: ${result.message}`);
  if (options.refuted === true) {
    writeFileSync(
      path.join(runDir, 'additions', 'refutation-01.json'),
      JSON.stringify({ items: [buildAddedRefutation('M04')] }),
    );
    writeRecommendations(runDir, [
      ...FINDING_RECOMMENDATIONS,
      { row: 'M04', disposition: 'confirmed', reason: 'The export leaks across tenants.' },
    ]);
    const queued = runQueue(runDir);
    if (!queued.ok) throw new Error(`queue failed: ${queued.message}`);
  }
  return runDir;
}

/** Writes `additions` into the run directory and runs `add` on it. */
export function runAdd(runDir: string, additions: unknown): ReturnType<typeof runCli> {
  const file = path.join(runDir, 'additions-input.json');
  writeFileSync(file, JSON.stringify(additions));
  return runCli(['add', '--run-dir', runDir, '--file', file, '--brief', BRIEF_FILE], buildContext('/nowhere'));
}

/** Runs `queue` with the flags of `buildRecommendedRun`'s rehearsal. */
export function runQueue(runDir: string): ReturnType<typeof runCli> {
  return runCli(
    ['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...RECOMMENDED_RUN_QUEUE_FLAGS],
    buildContext('/nowhere'),
  );
}

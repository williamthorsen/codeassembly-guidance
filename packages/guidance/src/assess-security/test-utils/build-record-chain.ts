import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { RECORDS_FILE } from '../records-file.ts';
import type { RecordInput } from '../records-schemas.ts';
import { AGENT, buildRunInput } from './build-records.ts';

/** One run of a chain fixture: its records after the manifest, and the findings that its seal mints when sealed. */
export interface RunSpec {
  records: ReadonlyArray<Exclude<RecordInput, { type: 'run' }>>;
  /** The seal's minted findings, by finding and observation ID; absent for an unsealed run. */
  minted?: ReadonlyArray<{ finding: string; observation: string }>;
}

const AT = '2026-12-19T10:00:00.000Z';

/**
 * Writes the records of a chain of runs, each following the one before it, under `root/run-{n}`, and returns the run
 * directories in chain order. Run `n` has the run ID that `buildRunId(n)` returns.
 */
export function buildRecordChain(root: string, runs: readonly RunSpec[]): string[] {
  const runDirs = runs.map((_run, position) => path.join(root, `run-${position + 1}`));
  for (const [position, run] of runs.entries()) {
    const runDir = runDirs[position] ?? '';
    const predecessorDir = runDirs[position - 1];
    const manifest = {
      ...buildRunInput(),
      runId: buildRunId(position + 1),
      predecessor: predecessorDir === undefined ? null : { path: predecessorDir, runId: buildRunId(position) },
    };
    const records: unknown[] = [manifest, ...run.records].map((record, index) => ({
      id: `r-${index + 1}`,
      at: AT,
      ...record,
    }));
    if (run.minted !== undefined) {
      records.push({
        id: `r-${records.length + 1}`,
        at: AT,
        type: 'seal',
        by: AGENT,
        minted: run.minted.map(({ finding, observation }) => ({
          finding,
          observation,
          evidence: findEvidence(run.records, observation),
        })),
      });
    }
    writeRecords(runDir, records);
  }
  return runDirs;
}

/** Returns the run ID of the `n`th run of a chain fixture. */
export function buildRunId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/** Writes `records` as the run's `records.jsonl`, creating the run directory. */
export function writeRecords(runDir: string, records: readonly unknown[]): void {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(path.join(runDir, RECORDS_FILE), records.map((record) => `${JSON.stringify(record)}\n`).join(''));
}

// region | Helpers

/** Returns the evidence that a seal copies from the run's observation. */
function findEvidence(records: RunSpec['records'], observation: string) {
  const record = records.find((candidate) => candidate.type === 'observation' && candidate.observation === observation);
  if (record?.type !== 'observation') throw new Error(`the fixture does not contain observation ${observation}`);
  const { type: _type, by: _by, ...evidence } = record;
  return evidence;
}

// endregion | Helpers

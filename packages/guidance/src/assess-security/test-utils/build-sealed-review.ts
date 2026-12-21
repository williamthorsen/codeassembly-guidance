import path from 'node:path';

import { appendRecord } from '../records.ts';
import { sealRun } from '../records-seal.ts';
import { buildObservation, buildRuling, buildRunInput } from './build-records.ts';

const NOW = new Date('2026-12-19T10:00:00.000Z');

const NO_TEXTS = { requireTexts: false };

/** Builds a sealed first review under `root/first` that mints M01 and M02, and returns its directory. */
export function buildSealedReview(root: string): string {
  const runDir = path.join(root, 'first');
  for (const input of [
    buildRunInput(),
    buildObservation({ observation: 'O01' }),
    buildObservation({ observation: 'O02', file: 'src/auth.ts' }),
    buildRuling({ observation: 'O01' }),
    buildRuling({ observation: 'O02' }),
  ]) {
    appendRecord(runDir, input, NOW);
  }
  sealRun(runDir, NOW, NO_TEXTS);
  return runDir;
}

/** Builds a sealed first review and an unsealed retest that follows it, and returns the retest's directory. */
export function buildRetest(root: string): string {
  const retest = path.join(root, 'retest');
  appendRecord(retest, buildRunInput({ predecessor: buildSealedReview(root) }), NOW);
  return retest;
}

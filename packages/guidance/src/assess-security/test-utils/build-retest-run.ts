import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { MergedFileSchema } from '../schemas.ts';
import { buildReviewedRun, REFUTATION } from './build-reviewed-run.ts';

/**
 * Builds a retest of the earlier run that carries M03 to the joined item, with a refutation that upholds each of its
 * merged items.
 */
export function buildRetestRun(earlierDir: string): string {
  const runDir = buildReviewedRun({ refutation: null, earlier: { runDir: earlierDir, carry: ['M03=top10/F01'] } });
  const merged = MergedFileSchema.parse(JSON.parse(readFileSync(path.join(runDir, 'merged.json'), 'utf8')));
  const [template] = REFUTATION.items;
  if (template === undefined) throw new Error('the refutation has no items');
  const items = merged.items.map(({ id }) => ({ ...template, item: id }));
  writeFileSync(path.join(runDir, 'refutation.json'), JSON.stringify({ items }));
  return runDir;
}

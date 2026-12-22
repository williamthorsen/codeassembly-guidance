import { existsSync } from 'node:fs';

import { CommandError } from './command-error.ts';
import type { RunRecord } from './run-record-schemas.ts';

/**
 * Returns the run's brief: `given`, the `--brief` path, when set, and else the path that the run record records. A
 * brief that neither names, or one that does not exist, is `missing-brief`.
 */
export function resolveBrief(record: RunRecord, given: string | undefined): string {
  return requireBrief(given ?? record.brief);
}

/** Returns `brief` when it names a file that exists, throwing `missing-brief` otherwise. */
export function requireBrief(brief: string | undefined): string {
  if (brief === undefined) {
    throw new CommandError('missing-brief', 'the run record does not record a brief; pass --brief', { path: null });
  }
  if (!existsSync(brief)) {
    throw new CommandError('missing-brief', `the brief ${brief} does not exist; pass --brief`, { path: brief });
  }
  return brief;
}

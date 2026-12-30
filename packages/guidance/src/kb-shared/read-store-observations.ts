import { join } from 'node:path';

import { type KbObservation, type KbReadProblem, openKbStore } from '@williamthorsen/kb/store';

/** A store's observations in id order, and each record file that did not map onto an observation. */
export interface StoreObservations {
  observations: KbObservation[];
  /** Each problem's `path` is absolute. */
  problems: KbReadProblem[];
}

/**
 * Reads every observation of the store at `storePath` through `kb`'s reader, whichever layout the store is in, and
 * returns them in ascending id order, which is capture order for ULID ids. Throws when the reader cannot open the
 * store, such as for a malformed `store.yaml`.
 */
export async function readStoreObservations(input: { storePath: string }): Promise<StoreObservations> {
  const reader = await openKbStore({ root: input.storePath });
  const { records, problems } = await reader.listObservations();
  return {
    observations: records.toSorted((left, right) => compareIds(left.id, right.id)),
    problems: problems.map((problem) => ({ path: join(input.storePath, problem.path), errors: problem.errors })),
  };
}

// region | Helpers

/** Orders two ids by code unit, which orders ULIDs by creation time. */
function compareIds(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

// endregion | Helpers

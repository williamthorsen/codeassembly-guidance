import { join } from 'node:path';

import { ASSERTIONS_DIR, MEMEX_ASSERTIONS_DIR, type StoreLayout } from '@williamthorsen/kb/layout';
import { type KbStoredAssertion, openKbStore } from '@williamthorsen/kb/store';

/** An assertion as `kb`'s reader returns it, with `path` absolute and the store-relative path beside it. */
export interface StoreAssertion extends KbStoredAssertion {
  relativePath: string;
}

/** An assertion file that did not map onto an assertion, with the errors that blocked it. */
export interface StoreAssertionProblem {
  path: string;
  relativePath: string;
  errors: string[];
}

/** A store's assertions in path order, each assertion file that did not map, and where the layout keeps them. */
export interface StoreAssertions {
  assertions: StoreAssertion[];
  problems: StoreAssertionProblem[];
  layout: StoreLayout;
  /** The store-relative folder under which the layout keeps assertions. */
  assertionsDir: string;
}

/**
 * Reads every assertion of the store at `storePath` through `kb`'s reader, whichever layout the store is in. Throws
 * when the reader cannot open the store, such as for a malformed `store.yaml`.
 */
export async function readStoreAssertions(input: { storePath: string }): Promise<StoreAssertions> {
  const reader = await openKbStore({ root: input.storePath });
  const { records, problems } = await reader.listAssertions();
  return {
    assertions: records.map((record) => ({
      ...record,
      path: join(input.storePath, record.path),
      relativePath: record.path,
    })),
    problems: problems.map((problem) => ({
      path: join(input.storePath, problem.path),
      relativePath: problem.path,
      errors: problem.errors,
    })),
    layout: reader.layout,
    assertionsDir: reader.layout === 'memex' ? MEMEX_ASSERTIONS_DIR : ASSERTIONS_DIR,
  };
}

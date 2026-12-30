import type { StoreLayout } from '@williamthorsen/kb/layout';
import { type AssertionChanges, type KbStoredAssertion, updateAssertion } from '@williamthorsen/kb/store';

import { applyLegacyChanges, toStoredAssertion } from './legacy-assertion.ts';
import { loadAssertion, toStorePath } from './load-assertion.ts';
import { loadNote } from './load-note.ts';
import { loadFailureToResult, validationFailure } from './prepare-operation.ts';
import type { EditFailure, ResolvedKb } from './types.ts';
import { writeBackNote } from './write-back.ts';

/** The changes that an operation prepared from the current record, with whatever else it reports. */
export interface PreparedChanges {
  ok: true;
  changes: AssertionChanges;
}

type Prepare<P extends PreparedChanges> = (
  record: KbStoredAssertion,
) => Promise<P | { ok: false; failure: EditFailure }> | P | { ok: false; failure: EditFailure };

export type EditAssertionOutcome<P extends PreparedChanges> =
  { ok: true; record: KbStoredAssertion; prepared: P } | { ok: false; failure: EditFailure };

/**
 * Reads the assertion at `notePath`, asks `prepare` for the changes to make, and writes them in the layout that the
 * store has: through `kb`'s `updateAssertion` in a memex store, and by rewriting the note in a legacy one.
 */
export async function editAssertion<P extends PreparedChanges>(
  input: EditAssertionInput<P>,
): Promise<EditAssertionOutcome<P>> {
  return input.layout === 'memex' ? editMemexAssertion(input) : editLegacyAssertion(input);
}

// region | Helpers

interface EditAssertionInput<P extends PreparedChanges> {
  kb: ResolvedKb;
  layout: StoreLayout;
  notePath: string;
  prepare: Prepare<P>;
}

/** Rewrites a legacy note, which may lie anywhere in its store, with the renderer that the helper has always used. */
async function editLegacyAssertion<P extends PreparedChanges>(
  input: EditAssertionInput<P>,
): Promise<EditAssertionOutcome<P>> {
  const loaded = await loadNote({ path: input.notePath });
  if (!loaded.ok) {
    return { ok: false, failure: loadFailureToResult(loaded) };
  }
  const storePath = toStorePath(input.kb.path, input.notePath);
  if (storePath === undefined) {
    throw new Error(`internal error: ${input.notePath} lies outside its store at ${input.kb.path}`);
  }

  const prepared = await input.prepare(toStoredAssertion(loaded.record, storePath));
  if (!prepared.ok) {
    return prepared;
  }

  const next = applyLegacyChanges(loaded.record, prepared.changes);
  const written = await writeBackNote({ path: input.notePath, record: next });
  if (!written.ok) {
    return { ok: false, failure: validationFailure(written.errors) };
  }
  return { ok: true, record: toStoredAssertion(next, storePath), prepared };
}

/** Writes the changes to a memex record through `kb`'s updater. */
async function editMemexAssertion<P extends PreparedChanges>(
  input: EditAssertionInput<P>,
): Promise<EditAssertionOutcome<P>> {
  const loaded = await loadAssertion({ root: input.kb.path, notePath: input.notePath });
  if (!loaded.ok) {
    return { ok: false, failure: loadFailureToResult(loaded) };
  }

  const prepared = await input.prepare(loaded.record);
  if (!prepared.ok) {
    return prepared;
  }

  const written = await updateAssertion({ root: input.kb.path, path: loaded.record.path, changes: prepared.changes });
  if (written.ok) {
    return { ok: true, record: written.record, prepared };
  }
  switch (written.reason) {
    case 'not-found':
      return {
        ok: false,
        failure: {
          ok: false,
          error: 'note-not-found',
          message: `the store does not list an assertion at ${input.notePath}`,
          details: { missingPath: input.notePath },
        },
      };
    case 'invalid':
      return { ok: false, failure: validationFailure(written.errors) };
    case 'exists':
      throw new Error(`internal error: updateAssertion refused ${input.notePath} as exists`);
    default: {
      const _exhaustive: never = written.reason;
      throw new Error(`unhandled updateAssertion refusal: ${String(_exhaustive)}`);
    }
  }
}

// endregion | Helpers

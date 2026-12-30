import { basename } from 'node:path';

import { detectStoreLayout } from '@williamthorsen/kb/layout';
import { updateAssertion } from '@williamthorsen/kb/store';

import { formatUtcTimestamp } from '../kb-shared/note-helpers.ts';
import { commitSupersede } from './commit-supersede.ts';
import { toStoredAssertion } from './legacy-assertion.ts';
import { loadAssertion, toStorePath } from './load-assertion.ts';
import { loadNote } from './load-note.ts';
import { prepareSupersedeWith } from './operations/supersede-with.ts';
import {
  absoluteNotePath,
  loadAliasesForKb,
  loadFailureToResult,
  resolveKbForPath,
  validationFailure,
} from './prepare-operation.ts';
import type { EditResult, EditSupersedeSuccess, ParsedArgs, ResolvedKb } from './types.ts';
import { renderGuarded } from './write-back.ts';

/**
 * Orchestrates `--supersede-with`: validates that both paths name notes in the same KB, then records the supersession
 * in the layout that the store has.
 */
export async function runSupersedeWith(input: {
  args: Extract<ParsedArgs, { operation: 'supersede-with' }>;
  startDir: string;
  now: Date;
  home?: string;
}): Promise<EditResult> {
  const oldPath = absoluteNotePath({ path: input.args.path, startDir: input.startDir });
  const newPath = absoluteNotePath({ path: input.args.newPath, startDir: input.startDir });

  if (oldPath === newPath) {
    return {
      ok: false,
      error: 'invalid-args',
      message: `supersede chain requires distinct paths; got the same path for old and new: ${oldPath}`,
    };
  }

  const oldKb = await resolveKbForPath({ notePath: oldPath, ...(input.home !== undefined && { home: input.home }) });
  if (!oldKb.ok) {
    return oldKb.failure;
  }
  const newKb = await resolveKbForPath({ notePath: newPath, ...(input.home !== undefined && { home: input.home }) });
  if (!newKb.ok) {
    return newKb.failure;
  }
  if (oldKb.kb.path !== newKb.kb.path) {
    return {
      ok: false,
      error: 'invalid-args',
      message: `supersede chain requires both notes in the same KB; old is in ${oldKb.kb.path}, new is in ${newKb.kb.path}`,
    };
  }

  const target = { oldPath, newPath, kb: oldKb.kb, now: input.now };
  return (await detectStoreLayout(oldKb.kb.path)) === 'memex' ? supersedeMemex(target) : supersedeLegacy(target);
}

// region | Helpers

interface SupersedeTarget {
  oldPath: string;
  newPath: string;
  kb: ResolvedKb;
  now: Date;
}

/** Returns a note's path relative to its store, which discovery has already placed under the store's root. */
function requireStorePath(root: string, notePath: string): string {
  const path = toStorePath(root, notePath);
  if (path === undefined) {
    throw new Error(`internal error: ${notePath} lies outside its store at ${root}`);
  }
  return path;
}

/**
 * Records the supersession in a legacy store: marks the old note with `superseded-by` and the `deprecated` tag, sets
 * `supersedes` on the new note, and commits both writes through `commitSupersede`.
 */
async function supersedeLegacy(input: SupersedeTarget): Promise<EditResult> {
  const { oldPath, newPath, kb } = input;
  const oldLoad = await loadNote({ path: oldPath });
  if (!oldLoad.ok) {
    return loadFailureToResult(oldLoad);
  }
  const newLoad = await loadNote({ path: newPath });
  if (!newLoad.ok) {
    return newLoad.reason === 'note-not-found' ? targetMissing(newPath) : loadFailureToResult(newLoad);
  }

  const aliases = await loadAliasesForKb({ kb });

  const prepared = prepareSupersedeWith({
    oldRecord: oldLoad.record,
    oldPath,
    newRecord: newLoad.record,
    newPath,
    kbPath: kb.path,
    aliases,
    now: input.now,
  });

  const oldRendered = renderGuarded(prepared.old);
  const newRendered = renderGuarded(prepared.new);
  if (!oldRendered.ok || !newRendered.ok) {
    const errors = [...(oldRendered.ok ? [] : oldRendered.errors), ...(newRendered.ok ? [] : newRendered.errors)];
    return validationFailure(errors);
  }

  const commitOutcome = await commitSupersede({
    oldPath,
    newPath,
    oldOriginalContent: oldLoad.content,
    oldNewContent: oldRendered.content,
    newNewContent: newRendered.content,
  });
  if (!commitOutcome.ok) {
    return {
      ok: false,
      error: 'partial-supersede',
      message: `supersede-with: failed to commit and could not roll back; both notes may be in an inconsistent state. Original error: ${commitOutcome.message}`,
      details: { oldPath, newPath },
    };
  }

  const success: EditSupersedeSuccess = {
    ok: true,
    operation: 'supersede-with',
    oldPath,
    newPath,
    kb: kb,
    oldRecord: toStoredAssertion(prepared.old, requireStorePath(kb.path, oldPath)),
    newRecord: toStoredAssertion(prepared.new, requireStorePath(kb.path, newPath)),
  };
  return success;
}

/**
 * Records the supersession in a memex store, which names it only on the new record: sets the new record's
 * `supersedes` to the old record's filename stem and leaves the old record unchanged.
 */
async function supersedeMemex(input: SupersedeTarget): Promise<EditResult> {
  const { oldPath, newPath, kb } = input;
  const oldLoad = await loadAssertion({ root: kb.path, notePath: oldPath });
  if (!oldLoad.ok) {
    return loadFailureToResult(oldLoad);
  }
  const newLoad = await loadAssertion({ root: kb.path, notePath: newPath, reader: oldLoad.reader });
  if (!newLoad.ok) {
    return newLoad.reason === 'note-not-found' ? targetMissing(newPath) : loadFailureToResult(newLoad);
  }

  const written = await updateAssertion({
    root: kb.path,
    path: newLoad.record.path,
    changes: { supersedes: basename(oldLoad.record.path, '.md'), updatedAt: formatUtcTimestamp(input.now) },
  });
  if (!written.ok) {
    if (written.reason === 'invalid') {
      return validationFailure(written.errors);
    }
    throw new Error(`internal error: updateAssertion refused ${newPath} as ${written.reason}`);
  }

  return {
    ok: true,
    operation: 'supersede-with',
    oldPath,
    newPath,
    kb,
    oldRecord: oldLoad.record,
    newRecord: written.record,
  };
}

/** Builds the failure for a `--supersede-with` target that does not exist. */
function targetMissing(newPath: string): EditResult {
  return {
    ok: false,
    error: 'supersede-target-missing',
    message: `--supersede-with target does not exist: ${newPath}`,
    details: { missingPath: newPath },
  };
}

// endregion | Helpers

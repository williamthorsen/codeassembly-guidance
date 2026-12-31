import { stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';

import { type KbStoredAssertion, type KbStoreReader, openKbStore } from '@williamthorsen/kb/store';

import { isEnoent } from '../lib/type-guards.ts';
import type { LoadFailure } from './load-note.ts';

/** Successful load: The reader lists the note as an assertion of its store. */
export interface AssertionLoadSuccess {
  ok: true;
  record: KbStoredAssertion;
  /** The reader that listed the record, for a caller that loads a second record of the same store. */
  reader: KbStoreReader;
}

export type AssertionLoadOutcome = AssertionLoadSuccess | LoadFailure;

/**
 * Loads the assertion at an absolute note path through `kb`'s reader, in the layout that its store has. A file that
 * the reader reports among its problems, or that exists without being listed as an assertion, becomes `note-parse`;
 * a path without a file becomes `note-not-found`.
 *
 * Pass `reader` to reuse an open store, because a memex open reads the whole store.
 */
export async function loadAssertion(input: {
  root: string;
  notePath: string;
  reader?: KbStoreReader;
}): Promise<AssertionLoadOutcome> {
  const reader = input.reader ?? (await openKbStore({ root: input.root }));
  const storePath = toStorePath(input.root, input.notePath);
  if (storePath === undefined) {
    return { ok: false, reason: 'note-not-found', path: input.notePath };
  }

  const { records, problems } = await reader.listAssertions();
  const record = records.find((candidate) => candidate.path === storePath);
  if (record !== undefined) {
    return { ok: true, record, reader };
  }
  const problem = problems.find((candidate) => candidate.path === storePath);
  if (problem !== undefined) {
    return { ok: false, reason: 'note-parse', path: input.notePath, parseError: problem.errors.join('; ') };
  }
  if (await isFile(input.notePath)) {
    return {
      ok: false,
      reason: 'note-parse',
      path: input.notePath,
      parseError: 'the store does not read this file as an assertion',
    };
  }
  return { ok: false, reason: 'note-not-found', path: input.notePath };
}

/** Returns the slash-separated path of `notePath` relative to `root`, or `undefined` when it lies outside `root`. */
export function toStorePath(root: string, notePath: string): string | undefined {
  const path = relative(root, notePath);
  if (path === '' || path.startsWith('..') || isAbsolute(path)) {
    return undefined;
  }
  return path.split(sep).join('/');
}

// region | Helpers

/** Reports whether a regular file exists at `path`. */
async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (isEnoent(error)) return false;
    throw error;
  }
}

// endregion | Helpers

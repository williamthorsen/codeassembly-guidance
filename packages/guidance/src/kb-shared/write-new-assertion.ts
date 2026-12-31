import { join } from 'node:path';

import { ASSERTIONS_DIR, type StoreLayout } from '@williamthorsen/kb/layout';
import { createAssertion, type KbStoredAssertion, type NewAssertion } from '@williamthorsen/kb/store';

/** The written assertion as `kb` reads it back, with its absolute path, or the reason that nothing was written. */
export type WriteNewAssertionOutcome =
  | { ok: true; path: string; record: KbStoredAssertion }
  | { ok: false; reason: 'collision'; existingPath: string }
  | { ok: false; reason: 'invalid-args' | 'invalid-title'; message: string };

/**
 * Writes a new assertion in `folder` under the assertions root of the store at `storePath`, in the layout that the
 * store has. A legacy store names the file after the title, so a title that cannot be a file name is refused as
 * `invalid-title` and one that the folder already contains as `collision`. Every other refusal by `kb`, such as a
 * folder that leaves the assertions root, is `invalid-args`.
 */
export async function writeNewAssertion(input: {
  storePath: string;
  layout: StoreLayout;
  folder: string | null;
  assertion: NewAssertion;
}): Promise<WriteNewAssertionOutcome> {
  if (input.layout === 'legacy') {
    const titleDefect = describeTitleDefect(input.assertion.title);
    if (titleDefect !== undefined) {
      return { ok: false, reason: 'invalid-title', message: titleDefect };
    }
  }

  const result = await createAssertion({ root: input.storePath, folder: input.folder, assertion: input.assertion });
  if (result.ok) {
    return { ok: true, path: join(input.storePath, result.record.path), record: result.record };
  }
  switch (result.reason) {
    case 'exists':
      return {
        ok: false,
        reason: 'collision',
        existingPath: join(
          input.storePath,
          ASSERTIONS_DIR,
          ...(input.folder === null ? [] : [input.folder]),
          `${input.assertion.title.trim()}.md`,
        ),
      };
    case 'invalid':
      return { ok: false, reason: 'invalid-args', message: result.errors.join('; ') };
    case 'not-found':
      throw new Error(`kb refused the new assertion as not-found: ${result.errors.join('; ')}`);
    default: {
      const _exhaustive: never = result.reason;
      throw new Error(`unhandled createAssertion refusal: ${String(_exhaustive)}`);
    }
  }
}

// region | Helpers

/** Describes why a title cannot name a legacy assertion's file, or returns `undefined` for a title that can. */
function describeTitleDefect(title: string): string | undefined {
  const trimmed = title.trim();
  if (trimmed === '') return 'title is empty after trimming whitespace';
  if (trimmed.includes('/') || trimmed.includes('\\')) return 'title cannot contain path separators';
  if (trimmed.includes('\0')) return 'title cannot contain null bytes';
  if (trimmed.includes('\n') || trimmed.includes('\r')) return 'title cannot contain newlines';
  // A `.` or `..` title would name the hidden file `.md` or `..md`, which an agent cannot have meant to choose.
  if (trimmed === '.' || trimmed === '..') return `title cannot be "${trimmed}"`;
  return undefined;
}

// endregion | Helpers

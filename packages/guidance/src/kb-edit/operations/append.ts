import type { AssertionChanges, KbStoredAssertion } from '@williamthorsen/kb/store';

import { formatUtcTimestamp } from '../../kb-shared/note-helpers.ts';

export interface AppendSuccess {
  ok: true;
  changes: AssertionChanges;
}

export interface AppendFailure {
  ok: false;
  reason: 'empty-addition';
  message: string;
}

export type AppendOutcome = AppendSuccess | AppendFailure;

/**
 * Returns the change that appends `addition` to the end of the record's body with a single separating blank line, and
 * bumps `updatedAt`.
 *
 * Trimming the trailing whitespace from both the body and the addition keeps the separating blank line unambiguous and
 * ends the note with a single newline. An addition that is empty after trimming is rejected, because the write would
 * change nothing.
 */
export function append(record: KbStoredAssertion, addition: string, now: Date): AppendOutcome {
  const trimmedAddition = addition.replace(/\s+$/, '');
  if (trimmedAddition === '') {
    return { ok: false, reason: 'empty-addition', message: '--append requires non-empty stdin' };
  }

  const trimmedBody = record.body.replace(/\s+$/, '');
  const newBody = `${trimmedBody}\n\n${trimmedAddition}\n`;

  return { ok: true, changes: { updatedAt: formatUtcTimestamp(now), body: newBody } };
}

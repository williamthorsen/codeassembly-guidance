/** Keeps a secret's value and personal data out of the note of an agent's journal entry. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { findFlaggedLines, findGeneratedTokens, listMaskedFragments } from './masked-view.ts';
import { findClasses, PERSONAL_DATA_CLASSES } from './personal-data.ts';
import type { RunRecord } from './run-record-schemas.ts';

/** The shortest fragment of a flagged line that a note may not repeat; a shorter one matches ordinary words. */
const MIN_FRAGMENT_CHARACTERS = 4;

/** The checks that `checkNote` can apply. */
export type NoteCheck = 'flagged-lines' | 'generated-token' | 'personal-data';

/**
 * Refuses with `sensitive-note` a note that contains personal data of any class, a token that looks generated, or a
 * value masked on a line that gitleaks flagged in the exported tree. The refusal names the reason and never the value.
 * Returns the checks applied: The flagged-line check needs the exported tree, which stage 6 removes.
 */
export function checkNote(note: string, runDir: string, record: RunRecord): NoteCheck[] {
  const classes = findClasses(note, PERSONAL_DATA_CLASSES);
  if (classes.length > 0) refuse(`it contains personal data (${classes.join(', ')})`);
  if (findGeneratedTokens(note).length > 0) refuse('it contains a token that looks generated');
  const exportRecord = record.export;
  if (exportRecord === undefined || !existsSync(exportRecord.out)) return ['personal-data', 'generated-token'];
  for (const [file, flaggedLines] of findFlaggedLines(runDir, record)) {
    const absolutePath = path.join(exportRecord.out, file);
    if (!existsSync(absolutePath)) continue;
    const fragments = listMaskedFragments(readFileSync(absolutePath, 'utf8'), new Set(flaggedLines.keys()));
    if (fragments.some((fragment) => countCharacters(fragment) >= MIN_FRAGMENT_CHARACTERS && note.includes(fragment))) {
      refuse(`it repeats a value from a flagged line of ${file}; cite the line as file:line instead`);
    }
  }
  return ['personal-data', 'generated-token', 'flagged-lines'];
}

/** Returns the number of characters in `text`, counting each user-perceived character, such as an emoji, once. */
export function countCharacters(text: string): number {
  return [...CHARACTER_SEGMENTER.segment(text)].length;
}

// region | Helpers

const CHARACTER_SEGMENTER = new Intl.Segmenter();

/** Throws the guard's refusal. */
function refuse(reason: string): never {
  throw new CommandError('sensitive-note', `--note was refused because ${reason}`);
}

// endregion | Helpers

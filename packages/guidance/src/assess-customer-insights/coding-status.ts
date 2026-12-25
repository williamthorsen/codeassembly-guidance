/**
 * Reports the next coding step of a support source from the files of its directory, so that a new run and a resumed
 * one take the same path. The result names steps, batches, and paths, never any message text.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { checkCodingsFile } from './check-codings.ts';
import { readCodebook } from './codebook.ts';
import { type Codebook, type Coder, CODERS, type CodingAssignments } from './coding-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { readAssignments } from './read-assignments.ts';
import { getBatchPath, getCodingDir, getCodingsPath, getFileSourceDir, listUnthemedFiles } from './run-files.ts';

/** The coding steps of a support source, in the order in which a run performs them. */
export const CODING_STEPS = [
  'prepare',
  'plan',
  'draft',
  'first-pass',
  'collect',
  'revise',
  'second-pass',
  'tally',
  'done',
] as const;

/** A batch that a coder has still to code, with the paths that the coder's dispatch names. */
export interface PendingBatch {
  coder: Coder;
  batch: number;
  batchPath: string;
  codingsPath: string;
}

/** What `coding-status` reports: the next step, the batches that it has to code, and the codebook's version. */
export interface CodingStatusResult {
  step: (typeof CODING_STEPS)[number];
  pending: PendingBatch[];
  codebookVersion: number | null;
}

/**
 * Returns the first coding step whose output the source's directory lacks. The codebook is revised at most once: A
 * step after `collect` is `revise` only while the unthemed file of the codebook's own version contains a conversation
 * and an earlier version has none.
 */
export function getCodingStatus(input: { runDir: string; source: string }): CodingStatusResult {
  requireConversationSource(input.runDir, input.source, 'coding-status');
  const sourceDir = getFileSourceDir(input.runDir, input.source);
  if (
    !existsSync(path.join(sourceDir, 'conversations.jsonl')) ||
    !existsSync(path.join(sourceDir, 'preparation.json'))
  ) {
    return { step: 'prepare', pending: [], codebookVersion: null };
  }
  const codingDir = getCodingDir(input.runDir, input.source);
  if (!existsSync(path.join(codingDir, 'assignments.json'))) {
    return { step: 'plan', pending: [], codebookVersion: null };
  }
  const assignments = readAssignments(input.runDir, input.source);
  return existsSync(path.join(codingDir, 'codebook.json'))
    ? getCodedStatus({ ...input, assignments, codebook: readCodebook(input.runDir, input.source) })
    : { step: 'draft', pending: [], codebookVersion: null };
}

// region | Helpers

/** The errors of `checkCodingsFile` that fault the codings file itself, so that coding its batch again repairs them. */
const UNUSABLE_FILE_CODES: ReadonlySet<string> = new Set(['invalid-input', 'unknown-codings-file']);

/** A support source with the assignments and the codebook against which its codings are checked. */
interface CodedSource {
  runDir: string;
  source: string;
  assignments: CodingAssignments;
  codebook: Codebook;
}

/**
 * Returns the batches of the coders given whose codings file is absent, is not the codings file of its batch, or has
 * a refusal, such as another codebook version.
 */
function findPendingBatches(input: CodedSource, coders: readonly Coder[]): PendingBatch[] {
  return coders.flatMap((coder) =>
    input.assignments[coder]
      .map(({ batch }) => ({
        coder,
        batch,
        batchPath: getBatchPath(input.runDir, input.source, coder, batch),
        codingsPath: getCodingsPath(input.runDir, input.source, coder, batch),
      }))
      .filter((entry) => !isCoded(input, entry.codingsPath)),
  );
}

/** Returns the step of a source that has a codebook, from its unthemed files, its codings, and its theme file. */
function getCodedStatus(input: CodedSource): CodingStatusResult {
  const codebookVersion = input.codebook.version;
  const unthemed = listUnthemedFiles(getCodingDir(input.runDir, input.source));
  if (unthemed.length === 0) {
    const pending = findPendingBatches(input, ['first']);
    return { step: pending.length > 0 ? 'first-pass' : 'collect', pending, codebookVersion };
  }
  const current = unthemed.find((entry) => entry.codebookVersion === codebookVersion);
  const isRevised = unthemed.some((entry) => entry.codebookVersion < codebookVersion);
  if (current !== undefined && !isRevised && readFileSync(current.file, 'utf8').trim() !== '') {
    return { step: 'revise', pending: [], codebookVersion };
  }
  const pending = findPendingBatches(input, CODERS);
  if (pending.length > 0) return { step: 'second-pass', pending, codebookVersion };
  const themesPath = path.join(getFileSourceDir(input.runDir, input.source), 'themes.json');
  return { step: existsSync(themesPath) ? 'done' : 'tally', pending: [], codebookVersion };
}

/** Reports whether a codings file exists and passes `check-codings`. */
function isCoded(input: CodedSource, file: string): boolean {
  if (!existsSync(file)) return false;
  try {
    return checkCodingsFile({ ...input, file }).refusals.length === 0;
  } catch (error) {
    // The next dispatch replaces a file that does not parse, which a coder leaves when it stops while it writes, and
    // a file that declares another coder or batch than its path implies.
    if (error instanceof CommandError && UNUSABLE_FILE_CODES.has(error.code)) return false;
    throw error;
  }
}

// endregion | Helpers

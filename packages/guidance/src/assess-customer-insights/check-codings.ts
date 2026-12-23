/**
 * Checks one coder's codings of one batch against the codebook and the batch's conversations. A refusal names its
 * conversation, its theme, and its reason, never the excerpt or any message text.
 */
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { findClasses, PERSONAL_DATA_CLASSES, type PersonalDataClass } from '../assess-security/personal-data.ts';
import { readCodebook } from './codebook.ts';
import { type Codebook, type CodingAssignments, type Codings, CodingsSchema } from './coding-schemas.ts';
import { type ConversationLine, ConversationLineSchema } from './conversation-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { readAssignments } from './read-assignments.ts';
import { getBatchPath, getCodingsPath, readJsonFile, readJsonLines } from './run-files.ts';

/** The fewest characters of an excerpt, after its whitespace runs collapse to one space. */
export const MIN_EXCERPT_CHARS = 15;

/** The most characters of an excerpt, after its whitespace runs collapse to one space. */
export const MAX_EXCERPT_CHARS = 300;

/** Why a coding is refused. */
export const REFUSAL_REASONS = [
  'codebook-version',
  'duplicate-conversation',
  'duplicate-theme',
  'excerpt-length',
  'missing-conversation',
  'not-verbatim',
  'personal-data',
  'unknown-conversation',
  'unknown-theme',
] as const;

/** A refused coding: its conversation and theme when the refusal concerns one, and the class of `personal-data`. */
export interface Refusal {
  reason: (typeof REFUSAL_REASONS)[number];
  conversation: string | null;
  theme: string | null;
  class?: PersonalDataClass;
}

/** What `check-codings` reports of one codings file. */
export interface CheckCodingsResult {
  file: string;
  coder: Codings['coder'];
  batch: number;
  passed: boolean;
  conversations: number;
  codings: number;
  excerptLength: { min: number; max: number };
  refusals: Refusal[];
}

/** Checks the codings file at `file`, after the source's assignments and codebook pass their own checks. */
export function checkCodings(input: { runDir: string; source: string; file: string }): CheckCodingsResult {
  requireConversationSource(input.runDir, input.source, 'check-codings');
  const assignments = readAssignments(input.runDir, input.source);
  const codebook = readCodebook(input.runDir, input.source);
  const { codings, refusals } = checkCodingsFile({ ...input, assignments, codebook });
  return {
    file: path.resolve(input.file),
    coder: codings.coder,
    batch: codings.batch,
    passed: refusals.length === 0,
    conversations: codings.conversations.length,
    codings: codings.conversations.reduce((sum, conversation) => sum + conversation.themes.length, 0),
    excerptLength: { min: MIN_EXCERPT_CHARS, max: MAX_EXCERPT_CHARS },
    refusals,
  };
}

/**
 * Reads a codings file and returns it with its refusals. Throws `unknown-codings-file` for a file that is not the
 * codings path that the assignments imply for its coder and batch, and `missing-batch` when that batch's file is
 * absent. The batch file, the only conversation text that the coder read, is the text that an excerpt is checked
 * against.
 */
export function checkCodingsFile(input: {
  runDir: string;
  source: string;
  file: string;
  assignments: CodingAssignments;
  codebook: Codebook;
}): { codings: Codings; refusals: Refusal[] } {
  const file = path.resolve(input.file);
  const codings = readJsonFile(file, CodingsSchema, 'missing-codings');
  const assigned = input.assignments[codings.coder].some((batch) => batch.batch === codings.batch);
  const expected = getCodingsPath(input.runDir, input.source, codings.coder, codings.batch);
  if (!assigned || path.resolve(expected) !== file) {
    throw new CommandError(
      'unknown-codings-file',
      `${file} is not the codings file that the assignments imply for the ${codings.coder} coder's batch ${codings.batch}`,
    );
  }
  const batch = readJsonLines(
    getBatchPath(input.runDir, input.source, codings.coder, codings.batch),
    ConversationLineSchema,
    'missing-batch',
  ).map((line) => line.value);
  return { codings, refusals: findRefusals(codings, batch, input.codebook) };
}

// region | Helpers

/** Returns a text with each whitespace run collapsed to one space, trimmed. */
function collapseWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

/** Returns the refusals of one excerpt: its length, whether a customer's message contains it, and personal data. */
function findExcerptRefusals(excerpt: string, conversation: ConversationLine | undefined): Refusal['reason'][] {
  const reasons: Refusal['reason'][] = [];
  const collapsed = collapseWhitespace(excerpt);
  if (collapsed.length < MIN_EXCERPT_CHARS || collapsed.length > MAX_EXCERPT_CHARS) reasons.push('excerpt-length');
  const customerTexts = (conversation?.messages ?? [])
    .filter((message) => message.role === 'customer')
    .map((message) => collapseWhitespace(message.text));
  if (conversation !== undefined && customerTexts.every((text) => !text.includes(collapsed))) {
    reasons.push('not-verbatim');
  }
  return reasons;
}

/** Returns every refusal of a codings file against its batch's conversations and the codebook. */
function findRefusals(codings: Codings, batch: readonly ConversationLine[], codebook: Codebook): Refusal[] {
  const refusals: Refusal[] = [];
  if (codings.codebookVersion !== codebook.version) {
    refusals.push({ reason: 'codebook-version', conversation: null, theme: null });
  }
  const byId = new Map(batch.map((conversation) => [conversation.id, conversation]));
  const themeIds = new Set(codebook.themes.map((theme) => theme.id));
  const seen = new Set<string>();
  for (const entry of codings.conversations) {
    const conversation = byId.get(entry.id);
    if (conversation === undefined) {
      refusals.push({ reason: 'unknown-conversation', conversation: entry.id, theme: null });
    }
    if (seen.has(entry.id)) refusals.push({ reason: 'duplicate-conversation', conversation: entry.id, theme: null });
    seen.add(entry.id);
    const applied = new Set<string>();
    for (const { theme, excerpt } of entry.themes) {
      const at = { conversation: entry.id, theme };
      if (!themeIds.has(theme)) refusals.push({ reason: 'unknown-theme', ...at });
      if (applied.has(theme)) refusals.push({ reason: 'duplicate-theme', ...at });
      applied.add(theme);
      for (const reason of findExcerptRefusals(excerpt, conversation)) refusals.push({ reason, ...at });
      const dataClasses = findClasses(collapseWhitespace(excerpt), PERSONAL_DATA_CLASSES);
      for (const dataClass of dataClasses) {
        refusals.push({ reason: 'personal-data', ...at, class: dataClass });
      }
    }
  }
  for (const conversation of batch) {
    if (!seen.has(conversation.id)) {
      refusals.push({ reason: 'missing-conversation', conversation: conversation.id, theme: null });
    }
  }
  return refusals;
}

// endregion | Helpers

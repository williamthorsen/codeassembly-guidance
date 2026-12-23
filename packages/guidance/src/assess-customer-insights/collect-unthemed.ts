/**
 * Collects the customer conversations that the first coder coded without a theme, the input from which the codebook
 * drafter revises the codebook. The result reports the path and counts, never any message text.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { checkImpliedCodings } from './check-codings.ts';
import { readCodebook } from './codebook.ts';
import { ConversationLineSchema } from './conversation-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { readAssignments } from './read-assignments.ts';
import { getBatchPath, getUnthemedPath, readJsonLines } from './run-files.ts';
import { compareConversationIds } from './schema-patterns.ts';

/** What `collect-unthemed` reports: its file and counts. */
export interface CollectUnthemedResult {
  path: string;
  codebookVersion: number;
  customerConversations: number;
  unthemed: number;
}

/**
 * Checks every first-coder codings file against the current codebook, then writes `coding/unthemed-v{nn}.jsonl`, named for that codebook's version: the line of
 * each customer conversation that the first coder coded without a theme, copied from its batch file, in ID order.
 */
export function collectUnthemed(input: { runDir: string; source: string }): CollectUnthemedResult {
  requireConversationSource(input.runDir, input.source, 'collect-unthemed');
  const assignments = readAssignments(input.runDir, input.source);
  const codebook = readCodebook(input.runDir, input.source);
  const checked = checkImpliedCodings({ ...input, assignments, codebook, coders: ['first'] });

  const rawById = new Map<string, string>();
  let customerConversations = 0;
  for (const entry of checked) {
    const unthemed = new Set<string>();
    for (const conversation of entry.codings.conversations) {
      if (!conversation.customerConversation) continue;
      customerConversations += 1;
      if (conversation.themes.length === 0) unthemed.add(conversation.id);
    }
    const lines = readJsonLines(
      getBatchPath(input.runDir, input.source, 'first', entry.batch),
      ConversationLineSchema,
      'missing-batch',
    );
    for (const line of lines) if (unthemed.has(line.value.id)) rawById.set(line.value.id, line.raw);
  }

  const file = getUnthemedPath(input.runDir, input.source, codebook.version);
  const ids = rawById.keys().toArray().toSorted(compareConversationIds);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, ids.map((id) => `${rawById.get(id) ?? ''}\n`).join(''));
  return { path: file, codebookVersion: codebook.version, customerConversations, unthemed: ids.length };
}

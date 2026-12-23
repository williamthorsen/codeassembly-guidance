/**
 * Splits a support source's prepared conversations into a pilot subset for the codebook drafter, batches of the whole
 * sample for the first coder, and batches of a shared subset for the second coder. The result reports paths and
 * counts, never any message text.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { CODERS, type CodingAssignments, CodingAssignmentsSchema } from './coding-schemas.ts';
import { ConversationLineSchema, PreparationSchema } from './conversation-schemas.ts';
import { requireConversationSource } from './prepare-conversations.ts';
import { hashBytes } from './read-assignments.ts';
import {
  getBatchPath,
  getCodingDir,
  getFileSourceDir,
  readJsonFile,
  readJsonLines,
  writeJsonFile,
} from './run-files.ts';

/** The conversations of a batch when `--batch-size` is not given. */
export const DEFAULT_BATCH_SIZE = 25;

/** The conversations of the pilot subset when `--pilot-size` is not given. */
export const DEFAULT_PILOT_SIZE = 30;

/** The conversations of the shared subset when `--shared-size` is not given. */
export const DEFAULT_SHARED_SIZE = 50;

/** What `plan-coding` reports: its files and counts. */
export interface PlanCodingResult {
  assignmentsPath: string;
  pilotPath: string;
  conversations: number;
  pilot: number;
  shared: number;
  sharedExcludesPilot: boolean;
  firstBatches: number;
  secondBatches: number;
}

/**
 * Ranks the conversations by SHA-256 of `{seed}:coding:{id}` with the preparation's seed, a tie going to the lower ID,
 * and writes `assignments.json`, `pilot.jsonl`, and each coder's batch files. Refuses with `coding-started` once a
 * codings file exists; otherwise replaces the pilot and the batches of an earlier plan.
 */
export function planCoding(input: {
  runDir: string;
  source: string;
  batchSize: string | undefined;
  pilotSize: string | undefined;
  sharedSize: string | undefined;
}): PlanCodingResult {
  requireConversationSource(input.runDir, input.source, 'plan-coding');
  const batchSize = parseSize('--batch-size', input.batchSize, DEFAULT_BATCH_SIZE);
  const pilotSize = parseSize('--pilot-size', input.pilotSize, DEFAULT_PILOT_SIZE);
  const sharedSize = parseSize('--shared-size', input.sharedSize, DEFAULT_SHARED_SIZE);
  const sourceDir = getFileSourceDir(input.runDir, input.source);
  const conversationsPath = path.join(sourceDir, 'conversations.jsonl');
  const preparationPath = path.join(sourceDir, 'preparation.json');
  for (const file of [conversationsPath, preparationPath]) {
    if (!existsSync(file)) {
      throw new CommandError('missing-conversations', `${file} does not exist; run prepare-conversations first`);
    }
  }
  const codingDir = getCodingDir(input.runDir, input.source);
  const started = listCoderFiles(codingDir, /\.codings\.json$/);
  if (started.length > 0) {
    throw new CommandError(
      'coding-started',
      `${started.length} codings files exist under ${codingDir}; plan-coding does not replace batches under them`,
    );
  }

  const digest = hashBytes(readFileSync(conversationsPath));
  const { seed } = readJsonFile(preparationPath, PreparationSchema, 'missing-conversations').sample;
  const lines = readJsonLines(conversationsPath, ConversationLineSchema, 'missing-conversations');
  const rawById = new Map(lines.map((line) => [line.value.id, line.raw]));
  if (rawById.size !== lines.length) {
    throw new CommandError('invalid-input', `${conversationsPath} contains a conversation ID twice`);
  }
  if (lines.length === 0)
    throw new CommandError('invalid-input', `${conversationsPath} does not contain a conversation`);

  const ranked = rawById
    .keys()
    .map((id) => ({ id, rank: hashRank(seed, id) }))
    .toArray()
    .toSorted((a, b) => a.rank.localeCompare(b.rank) || compareConversationIds(a.id, b.id))
    .map((entry) => entry.id);
  const pilot = ranked.slice(0, pilotSize);
  const pilotSet = new Set(pilot);
  const outsidePilot = ranked.filter((id) => !pilotSet.has(id));
  const sharedExcludesPilot = outsidePilot.length >= sharedSize;
  const shared = sharedExcludesPilot ? outsidePilot.slice(0, sharedSize) : ranked.slice(0, sharedSize);

  const assignments: CodingAssignments = CodingAssignmentsSchema.parse({
    seed,
    conversationsDigest: digest,
    batchSize,
    pilot: pilot.toSorted(compareConversationIds),
    first: chunkBatches(ranked, batchSize),
    second: chunkBatches(shared, batchSize),
    sharedExcludesPilot,
  });

  const pilotPath = path.join(codingDir, 'pilot.jsonl');
  const earlierFiles = [pilotPath, ...listCoderFiles(codingDir, /^batch-\d+\.jsonl$/)];
  for (const file of earlierFiles) rmSync(file, { force: true });
  writeLines(pilotPath, assignments.pilot, rawById);
  for (const coder of CODERS) {
    const batches = assignments[coder];
    for (const batch of batches) {
      writeLines(getBatchPath(input.runDir, input.source, coder, batch.batch), batch.conversations, rawById);
    }
  }
  const assignmentsPath = path.join(codingDir, 'assignments.json');
  writeJsonFile(assignmentsPath, assignments);
  return {
    assignmentsPath,
    pilotPath,
    conversations: ranked.length,
    pilot: pilot.length,
    shared: shared.length,
    sharedExcludesPilot,
    firstBatches: assignments.first.length,
    secondBatches: assignments.second.length,
  };
}

// region | Helpers

/** Splits conversation IDs, sorted in ID order, into numbered batches of at most `size`. */
function chunkBatches(ids: readonly string[], size: number): CodingAssignments['first'] {
  const sorted = ids.toSorted(compareConversationIds);
  const batches: CodingAssignments['first'] = [];
  for (let start = 0; start < sorted.length; start += size) {
    batches.push({ batch: batches.length + 1, conversations: sorted.slice(start, start + size) });
  }
  return batches;
}

/** Orders run-local conversation IDs by their number, so that `C10000` follows `C9999`. */
function compareConversationIds(a: string, b: string): number {
  return Number(a.slice(1)) - Number(b.slice(1));
}

/** Returns the hex SHA-256 of `{seed}:coding:{id}`, which ranks a conversation for the subsets. */
function hashRank(seed: string, id: string): string {
  return createHash('sha256').update(`${seed}:coding:${id}`).digest('hex');
}

/** Returns each file under the coders' directories whose name matches the pattern. */
function listCoderFiles(codingDir: string, pattern: RegExp): string[] {
  return CODERS.flatMap((coder) => {
    const dir = path.join(codingDir, coder);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => pattern.test(name))
      .map((name) => path.join(dir, name));
  });
}

/** Parses a size flag as a positive integer, `fallback` when absent. */
function parseSize(flag: string, value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const size = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(size) || size < 1) {
    throw new CommandError('invalid-args', `${flag} expects a positive integer, got "${value}"`);
  }
  return size;
}

/** Writes the raw lines of the conversations of those IDs, in that order, as a JSON Lines file. */
function writeLines(file: string, ids: readonly string[], rawById: ReadonlyMap<string, string>): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, ids.map((id) => `${rawById.get(id) ?? ''}\n`).join(''));
}

// endregion | Helpers

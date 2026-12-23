/**
 * Prepares a support-conversation export for a run: selects the conversations of a window, redacts them, and writes
 * them with the record of how they were selected and redacted. Neither the result nor the record contains any text,
 * name, email, or ID of the export.
 */
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { listExportFiles, readExportFile } from './conversation-export.ts';
import { type ConversationLine, type Preparation, PreparationSchema } from './conversation-schemas.ts';
import { type AdaptedConversation, adaptIntercomConversation, PART_LIMIT } from './intercom-conversations.ts';
import { buildEmptyRedactionCounts, redactConversation, type RedactionCounts } from './redact-conversation.ts';
import { getFileSourceDir, getSourceFormat, requireFileSource, resolveSourcePath } from './run-files.ts';
import { sampleConversations } from './sample-conversations.ts';
import type { InputSource } from './schemas.ts';

/** The sample size when `--sample-size` is not given. */
export const DEFAULT_SAMPLE_SIZE = 300;

/** The seed when `--seed` is not given, so that the same export yields the same sample. */
export const DEFAULT_SEED = '1';

/** What `prepare-conversations` reports: its files and counts that contain nothing of the export. */
export interface PrepareConversationsResult {
  conversationsPath: string;
  preparationPath: string;
  population: number;
  selected: number;
  method: Preparation['sample']['method'];
  leftOut: Preparation['leftOut'];
  redactions: Preparation['redactions'];
  truncated: number;
}

/**
 * Reads the export of a support file source in two passes, the first indexing every conversation and the second
 * redacting only the selected ones, and replaces `conversations.jsonl` and `preparation.json` once every selected
 * conversation is redacted. A relative export path resolves against `root`.
 */
export function prepareConversations(input: {
  runDir: string;
  source: string;
  from: string;
  to: string;
  sampleSize: string | undefined;
  seed: string | undefined;
  root: string;
  now: Date;
}): PrepareConversationsResult {
  const listed = requireConversationSource(input.runDir, input.source, 'prepare-conversations');
  const window = parseWindow(input.from, input.to);
  const sampleSize = parseSampleSize(input.sampleSize);
  const seed = parseSeed(input.seed);
  const exportDir = resolveSourcePath(listed.access, input.root);
  if (!existsSync(exportDir) || !statSync(exportDir).isDirectory()) {
    throw new CommandError('missing-export', `the export directory ${exportDir} does not exist`);
  }

  const scan = indexExport(exportDir);
  const entries = scan.index.values().toArray();
  const inWindow = entries.filter((entry) => entry.createdAt >= window.start && entry.createdAt < window.end);
  const population = inWindow.filter((entry) => entry.hasCustomerMessage);
  if (population.length === 0) {
    throw new CommandError(
      'empty-window',
      `${inWindow.length} conversations started from ${input.from} to ${input.to}, and none of them has a customer's message`,
    );
  }
  const sample = sampleConversations(population, sampleSize, seed);
  const selected = readSelected(scan.index, sample.selected);

  const redactions = buildEmptyRedactionCounts();
  const messages: Preparation['messages'] = { kept: {}, leftOut: {}, unrecognisedAuthor: 0 };
  let truncated = 0;
  let atPartLimit = 0;
  const lines: ConversationLine[] = selected.map((conversation, index) => {
    const redacted = redactConversation(conversation);
    addRedactionCounts(redactions, redacted.counts);
    addCounts(messages.kept, conversation.partCounts.kept);
    addCounts(messages.leftOut, conversation.partCounts.leftOut);
    messages.unrecognisedAuthor += conversation.partCounts.unrecognisedAuthor;
    if (redacted.truncated) truncated += 1;
    if (conversation.partCount === PART_LIMIT) atPartLimit += 1;
    return {
      id: `C${String(index + 1).padStart(4, '0')}`,
      startedAt: toIsoDateTime(conversation.createdAt),
      subject: redacted.subject,
      truncated: redacted.truncated,
      messages: redacted.messages.map((message) => ({
        role: message.role,
        at: toIsoDateTime(message.at),
        text: message.text,
      })),
    };
  });

  const leftOut = {
    outsideWindow: entries.length - inWindow.length,
    withoutCustomerMessage: inWindow.length - population.length,
  };
  const preparation: Preparation = PreparationSchema.parse({
    source: input.source,
    format: 'intercom-conversations',
    window: { from: input.from, to: input.to },
    population: population.length,
    leftOut,
    sample: { size: sample.selected.size, method: sample.method, seed, months: sample.months },
    redactions,
    messages,
    skippedObjects: scan.skippedObjects,
    repeatedConversations: scan.repeatedConversations,
    truncated,
    atPartLimit,
    preparedAt: input.now.toISOString(),
  });

  const dir = getFileSourceDir(input.runDir, input.source);
  const conversationsPath = path.join(dir, 'conversations.jsonl');
  const preparationPath = path.join(dir, 'preparation.json');
  mkdirSync(dir, { recursive: true });
  replaceFile(conversationsPath, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  replaceFile(preparationPath, `${JSON.stringify(preparation, null, 2)}\n`);
  return {
    conversationsPath,
    preparationPath,
    population: population.length,
    selected: lines.length,
    method: sample.method,
    leftOut,
    redactions,
    truncated,
  };
}

/**
 * Returns the run's file source of that ID, refusing a source that is not a support source in the
 * `intercom-conversations` format, the only conversations that `command` reads.
 */
export function requireConversationSource(runDir: string, source: string, command: string): InputSource {
  const listed = requireFileSource(runDir, source);
  if (listed.domain !== 'support') {
    throw new CommandError('not-support-source', `"${source}" is a ${listed.domain} source, not a support source`);
  }
  const format = getSourceFormat(listed);
  if (format !== 'intercom-conversations') {
    throw new CommandError('unsupported-format', `"${source}" has the format ${format}, which ${command} cannot read`);
  }
  return listed;
}

// region | Helpers

/** What the first pass keeps of a conversation: enough to select it and to find it again. */
interface IndexEntry {
  exportId: string;
  createdAt: number;
  updatedAt: number;
  hasCustomerMessage: boolean;
  file: string;
}

const SECONDS_PER_DAY = 86_400;

/** Adds each count to the target's count of the same key, which may be an inherited property's name. */
function addCounts(target: Record<string, number>, counts: Readonly<Record<string, number>>): void {
  for (const [key, count] of Object.entries(counts)) {
    target[key] = (Object.hasOwn(target, key) ? (target[key] ?? 0) : 0) + count;
  }
}

/** Adds each redaction count to the target's. */
function addRedactionCounts(target: RedactionCounts, counts: RedactionCounts): void {
  target.email += counts.email;
  target['ip-address'] += counts['ip-address'];
  target['payment-card'] += counts['payment-card'];
  target.phone += counts.phone;
  target.name.customer += counts.name.customer;
  target.name.staff += counts.name.staff;
}

/**
 * Indexes every conversation of the export at its latest `updated_at`, counting the objects that are not
 * conversations and the copies of a conversation beyond its first.
 */
function indexExport(exportDir: string): {
  index: Map<string, IndexEntry>;
  skippedObjects: number;
  repeatedConversations: number;
} {
  const index = new Map<string, IndexEntry>();
  let skippedObjects = 0;
  let repeatedConversations = 0;
  for (const file of listExportFiles(exportDir)) {
    for (const value of readExportFile(file)) {
      const conversation = adaptIntercomConversation(value);
      if (conversation === undefined) {
        skippedObjects += 1;
        continue;
      }
      const existing = index.get(conversation.exportId);
      if (existing !== undefined) repeatedConversations += 1;
      if (existing === undefined || conversation.updatedAt > existing.updatedAt) {
        index.set(conversation.exportId, {
          exportId: conversation.exportId,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
          hasCustomerMessage: conversation.messages.some((message) => message.role === 'customer'),
          file,
        });
      }
    }
  }
  return { index, skippedObjects, repeatedConversations };
}

/** Parses `--sample-size` as a positive integer, `DEFAULT_SAMPLE_SIZE` when absent. */
function parseSampleSize(value: string | undefined): number {
  if (value === undefined) return DEFAULT_SAMPLE_SIZE;
  const size = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(size) || size < 1) {
    throw new CommandError('invalid-args', `--sample-size expects a positive integer, got "${value}"`);
  }
  return size;
}

/** Parses `--seed` as a non-empty string, `DEFAULT_SEED` when absent. */
function parseSeed(value: string | undefined): string {
  if (value === undefined) return DEFAULT_SEED;
  if (value.trim() === '') throw new CommandError('invalid-args', '--seed expects a non-empty string');
  return value;
}

/** Parses the inclusive UTC dates of the window as epoch seconds, from the start of `from` to the end of `to`. */
function parseWindow(from: string, to: string): { start: number; end: number } {
  const start = parseIsoDate('--from', from);
  const toStart = parseIsoDate('--to', to);
  if (start > toStart) throw new CommandError('invalid-args', `--from ${from} is after --to ${to}`);
  return { start, end: toStart + SECONDS_PER_DAY };
}

/** Parses an ISO date as the epoch seconds of its UTC midnight, refusing a value that is not a real date. */
function parseIsoDate(flag: string, value: string): number {
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new CommandError('invalid-args', `${flag} expects an ISO date, YYYY-MM-DD, got "${value}"`);
  }
  return time / 1000;
}

/**
 * Reads again only the files that contain a selected conversation, and returns each selected conversation at its
 * indexed copy, in order of start time, then of export ID.
 */
function readSelected(index: ReadonlyMap<string, IndexEntry>, selected: ReadonlySet<string>): AdaptedConversation[] {
  const files = new Set<string>();
  for (const exportId of selected) {
    const entry = index.get(exportId);
    if (entry !== undefined) files.add(entry.file);
  }
  const found = new Map<string, AdaptedConversation>();
  for (const file of files.values().toArray().toSorted()) {
    for (const value of readExportFile(file)) {
      const conversation = adaptIntercomConversation(value);
      if (conversation === undefined || !selected.has(conversation.exportId)) continue;
      const entry = index.get(conversation.exportId);
      if (entry?.file === file && entry.updatedAt === conversation.updatedAt && !found.has(conversation.exportId)) {
        found.set(conversation.exportId, conversation);
      }
    }
  }
  return found
    .values()
    .toArray()
    .toSorted((a, b) => a.createdAt - b.createdAt || a.exportId.localeCompare(b.exportId));
}

/** Writes a file through a temporary file in the same directory, so that a reader never sees it half written. */
function replaceFile(file: string, content: string): void {
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, content);
  renameSync(temporary, file);
}

/** Returns epoch seconds as an ISO date-time in UTC. */
function toIsoDateTime(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString();
}

// endregion | Helpers

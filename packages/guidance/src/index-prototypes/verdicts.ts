import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { isEnoent, isRecord } from '../lib/type-guards.ts';
import { fail } from './failure.ts';
import { formatId, listLatestEntries, readManifest } from './manifest.ts';
import type { IndexPrototypesFailure, IndexPrototypesResult, Manifest, Verdict, VerdictItem } from './types.ts';

/** The file in a set directory that contains one verdict document per slug, whatever the set's target. */
export const VERDICTS_FILENAME = 'verdicts.json';

/**
 * Merges `incoming` into the set's verdict file, keeping for each slug the document with the later `updatedAt`; on a
 * tie, the incoming document replaces the stored one. Returns the merged verdicts, or a message naming the stored
 * file's defect, in which case nothing is written.
 */
export async function mergeVerdicts(
  setDir: string,
  incoming: ReadonlyMap<string, Verdict>,
): Promise<Map<string, Verdict> | string> {
  const stored = await readVerdicts(setDir);
  if (typeof stored === 'string') {
    return stored;
  }
  const merged = new Map(stored);
  for (const [slug, verdict] of incoming) {
    const current = merged.get(slug);
    if (current === undefined || verdict.updatedAt >= current.updatedAt) {
      merged.set(slug, verdict);
    }
  }
  await writeVerdicts(setDir, merged);
  return merged;
}

/** Parses a slug-keyed verdict object, returning the verdicts in its order or a message that names `label`. */
export function parseVerdictsText(text: string, label: string): Map<string, Verdict> | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return `${label} is not valid JSON`;
  }
  if (!isRecord(parsed)) {
    return `${label} must contain an object keyed by slug`;
  }
  const verdicts = new Map<string, Verdict>();
  for (const [slug, value] of Object.entries(parsed)) {
    const verdict = parseVerdict(slug, value);
    if (typeof verdict === 'string') {
      return `${label}: ${verdict}`;
    }
    verdicts.set(slug, verdict);
  }
  return verdicts;
}

/** Reads the set's verdict file, returning an empty map when it is absent, or a message naming its defect. */
export async function readVerdicts(setDir: string): Promise<Map<string, Verdict> | string> {
  const verdictsPath = path.join(setDir, VERDICTS_FILENAME);
  try {
    return parseVerdictsText(await readFile(verdictsPath, 'utf8'), verdictsPath);
  } catch (error) {
    if (isEnoent(error)) {
      return new Map();
    }
    throw error;
  }
}

/** Merges the slug-keyed verdict documents in the JSON file at `filePath` into the set's verdict file. */
export async function recordVerdicts(setDir: string, filePath: string): Promise<IndexPrototypesResult> {
  const manifest = await requireManifest(setDir);
  if ('error' in manifest) {
    return manifest;
  }

  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    if (isEnoent(error)) {
      return fail('verdicts-file-not-found', `${filePath} does not exist`);
    }
    throw error;
  }
  const incoming = parseVerdictsText(text, filePath);
  if (typeof incoming === 'string') {
    return fail('invalid-verdicts', incoming);
  }
  const merged = await mergeVerdicts(setDir, incoming);
  if (typeof merged === 'string') {
    return fail('invalid-verdicts', merged);
  }
  const verdictsPath = path.join(setDir, VERDICTS_FILENAME);
  const registered = new Set(manifest.entries.map((entry) => entry.slug));
  const recorded = incoming.keys().toArray();
  return {
    ok: true,
    command: 'record-verdicts',
    path: verdictsPath,
    recorded,
    stale: recorded.filter((slug) => !registered.has(slug)).toSorted(),
  };
}

/**
 * Reports the set's verdicts: the winner, the ranking, the rejections, and the slugs that have a verdict but are not in
 * the manifest. Ties between winner claims and between equal ranks go to the slug registered first.
 */
export async function reportVerdicts(setDir: string): Promise<IndexPrototypesResult> {
  const manifest = await requireManifest(setDir);
  if ('error' in manifest) {
    return manifest;
  }
  const verdicts = await readVerdicts(setDir);
  if (typeof verdicts === 'string') {
    return fail('invalid-verdicts', verdicts);
  }

  const latest = listLatestEntries(manifest);
  const decided: Array<{ item: VerdictItem; verdict: Verdict }> = [];
  for (const entry of latest) {
    const verdict = verdicts.get(entry.slug);
    if (verdict === undefined) {
      continue;
    }

    const id = formatId(entry.number, entry.version);
    decided.push({ item: { slug: entry.slug, id, title: entry.title, rank: verdict.rank }, verdict });
  }

  let winner: { item: VerdictItem; updatedAt: string } | null = null;
  for (const { item, verdict } of decided) {
    if (verdict.winner && !verdict.rejected && (winner === null || verdict.updatedAt > winner.updatedAt)) {
      winner = { item, updatedAt: verdict.updatedAt };
    }
  }
  const winnerSlug = winner?.item.slug;
  const ranking = decided
    .filter(({ item, verdict }) => !verdict.rejected && verdict.rank !== null && item.slug !== winnerSlug)
    .map(({ item }) => item)
    .toSorted((left, right) => (left.rank ?? 0) - (right.rank ?? 0));
  const registered = new Set(latest.map((entry) => entry.slug));

  return {
    ok: true,
    command: 'verdicts',
    undecided: decided.length === 0,
    winner: winner?.item ?? null,
    ranking,
    rejected: decided.filter(({ verdict }) => verdict.rejected).map(({ item }) => item),
    stale: verdicts
      .keys()
      .filter((slug) => !registered.has(slug))
      .toArray()
      .toSorted(),
  };
}

// region | Helpers

/** Returns true when `value` is an integer of at least 1, the only rank that the index page offers. */
function isRank(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

/** Returns the verdict in `value`, or a message naming the field of `slug` that is missing or has the wrong type. */
function parseVerdict(slug: string, value: unknown): Verdict | string {
  if (!isRecord(value)) {
    return `the verdict of "${slug}" must be an object`;
  }
  const { rejected, rank, winner, updatedAt } = value;
  if (typeof rejected !== 'boolean') {
    return `the verdict of "${slug}" must have a boolean "rejected"`;
  }
  if (typeof winner !== 'boolean') {
    return `the verdict of "${slug}" must have a boolean "winner"`;
  }
  if (rank !== null && !isRank(rank)) {
    return `the verdict of "${slug}" must have a "rank" that is null or an integer of at least 1`;
  }
  if (typeof updatedAt !== 'string') {
    return `the verdict of "${slug}" must have a string "updatedAt"`;
  }
  return { rejected, rank, winner, updatedAt };
}

/** Returns the set's manifest, or the failure for a set whose manifest is missing or invalid. */
async function requireManifest(setDir: string): Promise<IndexPrototypesFailure | Manifest> {
  const read = await readManifest(setDir);
  if (read.kind === 'missing') {
    return fail('manifest-not-found', `${setDir} does not contain a manifest; register a prototype first`);
  }
  if (read.kind === 'invalid') {
    return fail('invalid-manifest', read.message);
  }
  return read.manifest;
}

/**
 * Writes the verdict file through a sibling temporary file and a rename, so that a reader never sees a partial file.
 */
async function writeVerdicts(setDir: string, verdicts: ReadonlyMap<string, Verdict>): Promise<string> {
  await mkdir(setDir, { recursive: true });
  const targetPath = path.join(setDir, VERDICTS_FILENAME);
  const tempPath = path.join(setDir, `.${VERDICTS_FILENAME}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(tempPath, `${JSON.stringify(Object.fromEntries(verdicts), null, 2)}\n`, 'utf8');
    await rename(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
  return targetPath;
}

// endregion | Helpers

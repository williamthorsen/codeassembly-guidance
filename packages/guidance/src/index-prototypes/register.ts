import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { checkBand } from './band-commands.ts';
import { fail } from './failure.ts';
import { intakeScreenshot } from './intake-screenshot.ts';
import {
  DEFAULT_TARGET,
  formatId,
  isValidSlug,
  nextVersion,
  readManifest,
  resolveNumber,
  writeManifest,
} from './manifest.ts';
import { formatPrototypeTitle, readPageTitle } from './page-title.ts';
import { parseInputs, requireFlag } from './parse-args.ts';
import type { IndexPrototypesFailure, IndexPrototypesResult, Manifest, ManifestEntry, Note } from './types.ts';

/** Returns true when `value` parses as an http or https URL. */
export function isWebUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** Adds a registration to the set's manifest, creating the manifest on the set's first registration. */
export async function register(
  setDir: string,
  values: Record<string, string>,
  notes: Note[],
  now: Date,
): Promise<IndexPrototypesResult> {
  const slug = requireFlag(values, 'slug');
  if (!isValidSlug(slug)) {
    return fail('invalid-slug', `slug "${slug}" must match [a-z0-9][a-z0-9-]{0,39}`);
  }
  const url = readUrl(values['url']);
  if (typeof url !== 'string' && url !== null) {
    return url;
  }

  const read = await readManifest(setDir);
  if (read.kind === 'invalid') {
    return fail('invalid-manifest', read.message);
  }
  const existing = read.kind === 'ok' ? read.manifest : null;
  const set = resolveSet(existing, values['set-title'], values['target']);
  if ('error' in set) {
    return set;
  }
  const { setTitle, target } = set;

  const number = resolveRegistrationNumber(existing, slug, values['number']);
  if (typeof number !== 'number') {
    return number;
  }

  const version = nextVersion(existing, slug);
  const title = requireFlag(values, 'title');
  const source = values['source'];
  const mismatch = await checkSource(
    source,
    formatPrototypeTitle(setTitle, number, version, title),
    `${formatId(number, version)} ${title.trim()}`,
  );
  if (mismatch !== null) {
    return mismatch;
  }

  const stored = await storeScreenshot(values['screenshot'], setDir, slug, version);
  if ('error' in stored) {
    return stored;
  }

  const entry: ManifestEntry = {
    slug,
    number,
    version,
    registeredAt: now.toISOString(),
    title,
    url,
    source: source ?? null,
    lens: values['lens'] ?? null,
    inputs: parseInputs(values['inputs']),
    description: values['description'] ?? null,
    notes,
    shot: stored.shot,
  };

  const manifest: Manifest = {
    title: setTitle,
    target,
    indexUrl: existing?.indexUrl ?? null,
    summary: existing?.summary ?? null,
    entries: [...(existing?.entries ?? []), entry],
  };
  const manifestPath = await writeManifest(setDir, manifest);
  return { ok: true, command: 'register', manifestPath, entry };
}

// region | Helpers

/**
 * Returns the failure for a source that cannot be read as a file, whose `<title>` is not `expected`, or whose band
 * departs from the standard band with `expectedFirstLine`, and `null` for a conforming source or an absent one. A read
 * error other than a missing file or a directory propagates.
 */
async function checkSource(
  source: string | undefined,
  expected: string,
  expectedFirstLine: string,
): Promise<IndexPrototypesFailure | null> {
  if (source === undefined) {
    return null;
  }
  let html: string;
  try {
    html = await readFile(path.resolve(source), 'utf8');
  } catch (error) {
    if (isFileAbsenceError(error)) {
      return fail('source-not-found', `--source "${source}" is not a readable file`);
    }
    throw error;
  }
  const actual = readPageTitle(html);
  if (actual === expected) {
    return checkBand(html, expectedFirstLine);
  }
  const found = actual === null ? 'found no <title>' : `found "${actual}"`;
  return fail('title-mismatch', `the source's <title> must be "${expected}"; ${found}`);
}

/** Returns true for the error that reading a missing path or a directory raises. */
function isFileAbsenceError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'EISDIR');
}

/** Returns the registration's URL, `null` when it does not have one, or the failure for a URL that is not http(s). */
function readUrl(url: string | undefined): string | null | IndexPrototypesFailure {
  if (url === undefined) {
    return null;
  }
  return isWebUrl(url) ? url : fail('invalid-url', `--url "${url}" is not an http or https URL`);
}

/**
 * Returns the number that a registration of `slug` takes: the one that the set assigns when `requested` is absent,
 * or the requested one once it is checked. A registered slug keeps its number, a new slug cannot take a number that
 * another slug already has, and the value must be a positive integer; for a request that fails one of those, returns
 * the failure.
 */
function resolveRegistrationNumber(
  manifest: Manifest | null,
  slug: string,
  requested: string | undefined,
): number | IndexPrototypesFailure {
  const assigned = resolveNumber(manifest, slug);
  if (requested === undefined) {
    return assigned;
  }
  const number = Number(requested);
  if (!Number.isSafeInteger(number) || number < 1) {
    return fail('number-conflict', `--number "${requested}" must be a positive integer`);
  }
  const entries = manifest?.entries ?? [];
  if (entries.some((entry) => entry.slug === slug)) {
    return assigned === number
      ? number
      : fail('number-conflict', `slug "${slug}" is number ${assigned}, not ${number}`);
  }
  const holder = entries.find((entry) => entry.number === number);
  return holder === undefined ? number : fail('number-conflict', `number ${number} belongs to slug "${holder.slug}"`);
}

/**
 * Returns the set's title and target after this registration: the given title or the recorded one, and the target
 * that `resolveTarget` settles. The set's first registration must give a title.
 */
function resolveSet(
  manifest: Manifest | null,
  title: string | undefined,
  target: string | undefined,
): IndexPrototypesFailure | { setTitle: string; target: string } {
  const setTitle = title ?? manifest?.title;
  if (setTitle === undefined) {
    return fail('missing-set-title', 'the first registration in a set requires --set-title');
  }
  const resolved = resolveTarget(manifest, target);
  return typeof resolved === 'string' ? { setTitle, target: resolved } : resolved;
}

/**
 * Returns the set's target: the one that its manifest records, or, on the set's first registration, the requested one
 * or `claude-artifact`. A requested target that is not slug-shaped, or that differs from the recorded one, fails.
 */
function resolveTarget(manifest: Manifest | null, requested: string | undefined): string | IndexPrototypesFailure {
  if (requested !== undefined && !isValidSlug(requested)) {
    return fail('invalid-target', `--target "${requested}" must match [a-z0-9][a-z0-9-]{0,39}`);
  }
  if (manifest === null) {
    return requested ?? DEFAULT_TARGET;
  }
  if (requested !== undefined && requested !== manifest.target) {
    return fail('target-conflict', `the set's target is "${manifest.target}", not "${requested}"`);
  }
  return manifest.target;
}

/**
 * Copies the screenshot into the set under the registration's version and returns its set-relative path, `null` when
 * the registration does not have a screenshot, or the intake's failure.
 */
async function storeScreenshot(
  screenshot: string | undefined,
  setDir: string,
  slug: string,
  version: number,
): Promise<IndexPrototypesFailure | { shot: string | null }> {
  if (screenshot === undefined) {
    return { shot: null };
  }
  const intake = await intakeScreenshot({ sourcePath: path.resolve(screenshot), setDir, slug, version });
  return intake.ok ? { shot: intake.shot } : fail(intake.error, intake.message);
}

// endregion | Helpers

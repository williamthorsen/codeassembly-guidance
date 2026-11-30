import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { isEnoent } from '../lib/type-guards.ts';
import {
  BAND_EXAMPLE_DATA,
  BAND_EXAMPLE_HOOKS,
  countLegacyDemoElements,
  extractBand,
  insertBand,
  parseBandData,
  renderBand,
} from './band.ts';
import { fail } from './failure.ts';
import type { IndexPrototypesFailure, IndexPrototypesResult } from './types.ts';

/**
 * Returns the failure for a page whose band departs from the standard, and `null` for a conforming one. The page
 * conforms when it does not contain a `data-demo` element outside its band block, and its block is the rendering of
 * its own embedded data, whose first line is `expectedFirstLine`.
 */
export function checkBand(html: string, expectedFirstLine: string): IndexPrototypesFailure | null {
  const legacy = countLegacyDemoElements(html);
  if (legacy > 0) {
    return fail('legacy-band', `the page contains ${String(legacy)} data-demo element(s) outside the standard band`);
  }
  const extracted = extractBand(html);
  if (extracted === 'missing') {
    return fail('band-missing', 'the page does not contain a demo band block; write one with `band`');
  }
  const parsed = extracted === 'unreadable' ? null : parseBandData(extracted.data);
  if (parsed === null || !parsed.ok) {
    const reason = parsed === null ? 'is not readable JSON' : parsed.message;
    return fail('band-mismatch', `the band's embedded data ${reason}`);
  }
  const firstLine = `${parsed.data.id} ${parsed.data.title}`;
  if (firstLine !== expectedFirstLine) {
    return fail('band-mismatch', `the band's first line must be "${expectedFirstLine}"; found "${firstLine}"`);
  }
  if (typeof extracted !== 'string' && renderBand(parsed.data) !== extracted.block) {
    return fail('band-mismatch', 'the band block differs from the rendering of its own data; rewrite it with `band`');
  }
  return null;
}

/** Writes the band rendered from the data file at `dataPath` into the page at `pagePath`. */
export async function runBand(dataPath: string, pagePath: string): Promise<IndexPrototypesResult> {
  const dataText = await readOptionalFile(dataPath);
  if (dataText === null) {
    return fail('invalid-band-data', `--data "${dataPath}" is not a readable file`);
  }
  let value: unknown;
  try {
    value = JSON.parse(dataText);
  } catch {
    return fail('invalid-band-data', `--data "${dataPath}" is not valid JSON`);
  }
  const parsed = parseBandData(value);
  if (!parsed.ok) {
    return fail('invalid-band-data', `--data "${dataPath}": ${parsed.message}`);
  }
  const page = path.resolve(pagePath);
  const html = await readOptionalFile(page);
  if (html === null) {
    return fail('source-not-found', `--page "${pagePath}" is not a readable file`);
  }
  const legacy = countLegacyDemoElements(html);
  if (legacy > 0) {
    return fail(
      'legacy-band',
      `--page "${pagePath}" contains ${String(legacy)} data-demo element(s) outside the standard band; remove the old band and its scene script first`,
    );
  }
  const written = insertBand(html, renderBand(parsed.data));
  if (written === null) {
    return fail('missing-body', `--page "${pagePath}" does not have a <body> tag to put the band in`);
  }
  await writeFile(page, written, 'utf8');
  return { ok: true, command: 'band', page };
}

/** Returns the band data embedded in the page at `pagePath`. */
export async function runBandData(pagePath: string): Promise<IndexPrototypesResult> {
  const html = await readOptionalFile(path.resolve(pagePath));
  if (html === null) {
    return fail('source-not-found', `--page "${pagePath}" is not a readable file`);
  }
  const extracted = extractBand(html);
  if (extracted === 'missing') {
    return fail('band-missing', `--page "${pagePath}" does not contain a demo band block`);
  }
  if (extracted === 'unreadable') {
    return fail('band-mismatch', `the band's embedded data in --page "${pagePath}" is not readable JSON`);
  }
  return { ok: true, command: 'band-data', data: extracted.data };
}

/** Returns the example band data and the hooks skeleton. */
export function runBandExample(): IndexPrototypesResult {
  return { ok: true, command: 'band-example', data: BAND_EXAMPLE_DATA, hooks: BAND_EXAMPLE_HOOKS };
}

// region | Helpers

/** Reads a text file, returning `null` when the path is missing or is a directory. */
async function readOptionalFile(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if (isEnoent(error) || (error instanceof Error && 'code' in error && error.code === 'EISDIR')) {
      return null;
    }
    throw error;
  }
}

// endregion | Helpers

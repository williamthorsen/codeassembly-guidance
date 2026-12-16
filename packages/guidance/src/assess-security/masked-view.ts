import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { DIGIT_RUN, EMAIL } from './personal-data.ts';
import type { ExportRecord } from './schemas.ts';

/** The number of lines that `show` prints when `--to` is not given. */
export const DEFAULT_LINE_COUNT = 200;

/** One line of a masked view. */
export interface MaskedLine {
  number: number;
  text: string;
}

/** A range of lines of an exported file, masked by `maskSource`. */
export interface MaskedView {
  file: string;
  totalLines: number;
  lines: MaskedLine[];
}

/**
 * Reads lines `from` to `to` of an exported file and masks them. The file must be one of the exported files, and not a
 * symbolic link or a binary file. A range past the end of the file is clamped to it.
 */
export function showMasked(exported: ExportRecord, file: string, from: number, to: number | undefined): MaskedView {
  const relative = path.normalize(file);
  if (path.isAbsolute(relative) || relative.split(path.sep).includes('..')) {
    throw new CommandError('invalid-args', `--file must be a path inside the exported tree: ${file}`);
  }
  if (!exported.files.includes(relative)) {
    throw new CommandError('invalid-args', `--file is not one of the exported files: ${relative}`);
  }
  if (to !== undefined && to < from) throw new CommandError('invalid-args', '--to may not be below --from');
  const absolute = path.join(exported.out, relative);
  if (lstatSync(absolute).isSymbolicLink()) {
    throw new CommandError('invalid-args', `--file names a symbolic link: ${relative}`);
  }
  const content = readFileSync(absolute, 'utf8');
  if (content.includes('\0')) throw new CommandError('invalid-args', `--file names a binary file: ${relative}`);

  const masked = maskSource(content);
  const last = Math.min(to ?? from + DEFAULT_LINE_COUNT - 1, masked.length);
  const lines = masked.slice(from - 1, last).map((text, index) => ({ number: from + index, text }));
  return { file: relative, totalLines: masked.length, lines };
}

/**
 * Masks a source text line by line. Each string literal's content becomes `«str:{length}»`. Outside a literal, the
 * unquoted value assigned to a key whose name suggests a secret becomes `«value:{length}»`, a URL's credentials
 * `«userinfo»`, each token that looks generated `«token:{length}»`, each email `«email@{domain}»`, and each run
 * of seven or more digits `«digits:{count}»`. A literal opened by a backtick or a triple quote continues onto later
 * lines; a literal opened by a single or double quote ends at its line's end, so an apostrophe in prose masks the
 * rest of its line only.
 */
export function maskSource(content: string): string[] {
  const lines = content.split('\n');
  if (content.endsWith('\n')) lines.pop();
  let open: string | undefined;
  return lines.map((line) => {
    const result = maskLine(line, open);
    open = result.open;
    return result.text;
  });
}

// region | Helpers

const MULTI_LINE_DELIMITERS = new Set(['"""', "'''", '`']);

/**
 * An assignment, by `=` or `:`, to a key whose name suggests a secret, with an unquoted value. It covers `.env`, YAML,
 * INI, and shell files, which keep such values unquoted.
 */
const SECRET_ASSIGNMENT =
  /([\w.-]*(?:pass(?:word|wd)?|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|auth)[\w.-]*\s*(?:=|:)(?![=:])\s*)(\S.*)/i;

/** A run of the characters from which generated keys and tokens are drawn, base64 padding included. */
const TOKEN_CANDIDATE = /[\w+/-]{20,}={0,2}/g;

/** The credentials of a URL, between `://` and `@`. */
const URL_USERINFO = /\b([a-z][a-z\d+.-]*:\/\/)[^\s/@«»]+@/gi;

/** Returns the index of the delimiter that closes a literal, skipping escaped characters, or -1. */
function findClose(line: string, start: number, delimiter: string): number {
  for (let index = start; index < line.length; index += 1) {
    if (line[index] === '\\') {
      index += 1;
    } else if (line.startsWith(delimiter, index)) {
      return index;
    }
  }
  return -1;
}

/** Reports whether a run of token characters looks generated: mixed case with digits, or long hexadecimal. */
function isGenerated(candidate: string): boolean {
  const hasMixedCase = /[a-z]/.test(candidate) && /[A-Z]/.test(candidate);
  return (hasMixedCase && /\d/.test(candidate)) || /^[\da-f]{32,}$/i.test(candidate);
}

/** Masks one line, given the delimiter of a literal left open by the previous line, and returns the one it leaves. */
function maskLine(line: string, initial: string | undefined): { text: string; open: string | undefined } {
  let text = '';
  let open = initial;
  let index = 0;
  let plainStart = 0;
  while (index < line.length) {
    if (open !== undefined) {
      const close = findClose(line, index, open);
      const end = close === -1 ? line.length : close;
      text += maskLiteral(end - index);
      if (close === -1) return { text, open: MULTI_LINE_DELIMITERS.has(open) ? open : undefined };
      text += open;
      index = close + open.length;
      plainStart = index;
      open = undefined;
      continue;
    }
    const delimiter = readDelimiter(line, index);
    if (delimiter === undefined) {
      index += 1;
      continue;
    }
    text += maskPlain(line.slice(plainStart, index)) + delimiter;
    index += delimiter.length;
    plainStart = index;
    open = delimiter;
  }
  const carried = open !== undefined && MULTI_LINE_DELIMITERS.has(open) ? open : undefined;
  return { text: text + maskPlain(line.slice(plainStart)), open: carried };
}

/** Returns the mask of a literal's content, or nothing when the content is empty. */
function maskLiteral(length: number): string {
  return length === 0 ? '' : `«str:${length}»`;
}

/** Masks the secret-like values, emails, and long digit runs in text outside a literal. */
function maskPlain(text: string): string {
  return text
    .replace(SECRET_ASSIGNMENT, (_match, key: string, value: string) => `${key}«value:${value.length}»`)
    .replaceAll(URL_USERINFO, (_match, scheme: string) => `${scheme}«userinfo»@`)
    .replaceAll(TOKEN_CANDIDATE, (candidate) => (isGenerated(candidate) ? `«token:${candidate.length}»` : candidate))
    .replaceAll(EMAIL, (_match, domain: string) => `«email@${domain}»`)
    .replaceAll(DIGIT_RUN, (run) => {
      const digits = run.replaceAll(/\D/g, '').length;
      return digits >= 7 ? `«digits:${digits}»` : run;
    });
}

/** Returns the delimiter that opens a literal at `index`, if any. */
function readDelimiter(line: string, index: number): string | undefined {
  const tripled = ['"""', "'''"].find((delimiter) => line.startsWith(delimiter, index));
  if (tripled !== undefined) return tripled;
  const character = line[index];
  return character === '"' || character === "'" || character === '`' ? character : undefined;
}

// endregion | Helpers

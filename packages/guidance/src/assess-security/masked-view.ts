import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { readResults } from './dispose.ts';
import { describeFlaggedValue, type FlaggedValueFacts } from './flagged-value.ts';
import { DIGIT_RUN, EMAIL, IPV4_CANDIDATE, IPV6_CANDIDATE, isPublicAddress } from './personal-data.ts';
import type { RunRecord } from './run-record-schemas.ts';
import type { ExportRecord } from './schemas.ts';

/** The number of lines that `show` prints when `--to` is not given. */
export const DEFAULT_LINE_COUNT = 200;

/** What a masked view states about a line that the gitleaks tree scan flags, without its values. */
export interface FlaggedLineFacts {
  rules: string[];
  values: FlaggedValueFacts[];
}

/** One line of a masked view. */
export interface MaskedLine {
  number: number;
  text: string;
  flagged?: FlaggedLineFacts;
}

/** One line of a rendered source, before it is numbered. */
export interface RenderedLine {
  text: string;
  flagged?: FlaggedLineFacts;
}

/** Per exported file, the gitleaks rule IDs that name each flagged line, sorted and without duplicates. */
export type FlaggedLines = Map<string, Map<number, string[]>>;

/** A range of lines of an exported file, masked by `maskSource`. */
export interface MaskedView {
  file: string;
  totalLines: number;
  lines: MaskedLine[];
}

/**
 * Returns, per exported file, the lines that the saved gitleaks tree scan flags, whether or not a result was dismissed,
 * with the rules that flag each. The map is empty when the run record does not contain any gitleaks results.
 */
export function findFlaggedLines(runDir: string, record: RunRecord): FlaggedLines {
  const flagged: FlaggedLines = new Map();
  const output = record.baseline?.tools.find((tool) => tool.name === 'gitleaks')?.output;
  if (output === undefined || output === null) return flagged;
  const { results } = readResults(path.join(runDir, output));
  for (const result of results) {
    if (result.detail !== 'tree' || result.file === null || result.startLine === null) continue;
    const lines = flagged.get(result.file) ?? new Map<number, string[]>();
    for (let line = result.startLine; line <= (result.endLine ?? result.startLine); line += 1) {
      lines.set(line, [...new Set([...(lines.get(line) ?? []), result.rule])].toSorted());
    }
    flagged.set(result.file, lines);
  }
  return flagged;
}

/**
 * Reads lines `from` to `to` of an exported file and masks them, each flagged line whole unless `revealFlagged` is set.
 * The file must be one of the exported files, and not a symbolic link or a binary file. A range past the end of the
 * file is clamped to it.
 */
export function showMasked(
  exported: ExportRecord,
  file: string,
  from: number,
  to: number | undefined,
  flagged: FlaggedLines = new Map(),
  revealFlagged = false,
): MaskedView {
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

  const rendered = renderSource(content, flagged.get(relative.split(path.sep).join('/')), revealFlagged);
  const last = Math.min(to ?? from + DEFAULT_LINE_COUNT - 1, rendered.length);
  const lines = rendered.slice(from - 1, last).map((line, index) => ({ number: from + index, ...line }));
  return { file: relative, totalLines: rendered.length, lines };
}

/**
 * Masks a source text line by line. Each line numbered in `flagged` becomes `«flagged:{length}»`. On the other lines,
 * each string literal's content becomes `«str:{length}»`. Outside a literal, the unquoted value assigned to a key whose
 * name suggests a secret becomes `«value:{length}»`, a URL's credentials and the credentials of a `-u` or `--user`
 * option `«userinfo»`, each token that looks generated `«token:{length}»`, each email `«email@{domain}»`, each public
 * IP address `«ip»`, and each run of seven or more digits `«digits:{count}»`. A literal opened by a backtick or a
 * triple quote continues onto later lines; a literal opened by a single or double quote ends at its line's end, so an
 * apostrophe in prose masks the rest of its line only.
 */
export function maskSource(content: string, flagged: ReadonlySet<number> = new Set()): string[] {
  const rules = new Map([...flagged].map((line) => [line, []]));
  return renderSource(content, rules).map(({ text }) => text);
}

/**
 * Renders a source text as `maskSource` masks it, adding to each line that `flagged` names the rules that flag it and
 * the facts of each value that the line's masking finds, or of the trimmed line when it finds none. With
 * `revealFlagged`, a flagged line's text is its raw text.
 */
export function renderSource(
  content: string,
  flagged: ReadonlyMap<number, readonly string[]> = new Map(),
  revealFlagged = false,
): RenderedLine[] {
  const lines = content.split('\n');
  if (content.endsWith('\n')) lines.pop();
  let open: string | undefined;
  return lines.map((line, index) => {
    const rules = flagged.get(index + 1);
    const fragments: string[] = [];
    const result = maskLine(line, open, rules === undefined ? undefined : fragments);
    open = result.open;
    if (rules === undefined) return { text: result.text };
    const values = (fragments.length > 0 ? fragments : [line.trim()]).map((value) => describeFlaggedValue(value));
    return { text: revealFlagged ? line : `«flagged:${line.length}»`, flagged: { rules: [...rules], values } };
  });
}

/**
 * Returns the text that `maskSource` would mask on each line that `flaggedLineNumbers` names, a line's literal contents
 * and secret-like values, so that a caller can check other text for them.
 */
export function listMaskedFragments(content: string, flaggedLineNumbers: ReadonlySet<number>): string[] {
  const fragments: string[] = [];
  let open: string | undefined;
  for (const [index, line] of content.split('\n').entries()) {
    const result = maskLine(line, open, flaggedLineNumbers.has(index + 1) ? fragments : undefined);
    open = result.open;
  }
  return fragments;
}

/** Returns each run of token characters in `text` that looks generated, other than a git object ID. */
export function findGeneratedTokens(text: string): string[] {
  return text
    .matchAll(TOKEN_CANDIDATE)
    .map(([candidate]) => candidate)
    .filter((candidate) => isGenerated(candidate) && !/^(?:[\da-f]{40}|[\da-f]{64})$/.test(candidate))
    .toArray();
}

// region | Helpers

const MULTI_LINE_DELIMITERS = new Set(['"""', "'''", '`']);

/**
 * An assignment, by `=` or `:`, to a key whose name suggests a secret, with an unquoted value. It covers `.env`, YAML,
 * INI, and shell files, which keep such values unquoted. `key` and `pw` count only as a whole segment of the name.
 */
const SECRET_ASSIGNMENT =
  /([\w.-]*(?:pass(?:word|wd)?|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|auth|(?<![a-z\d])(?:key|pw)(?![a-z\d]))[\w.-]*\s*(?:=|:)(?![=:])\s*)(\S.*)/i;

/** The `user:password` argument of a `-u` or `--user` option, as curl and similar clients take it. */
const USER_OPTION = /((?:^|\s)(?:-u|--user)(?:\s+|=))[^\s:«»]+:\S+/g;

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

/**
 * Reports whether a run of token characters looks generated: letters with digits, at least four of them when the
 * letters are of one case so that a path or a name with a version number stays readable, or long hexadecimal.
 */
function isGenerated(candidate: string): boolean {
  if (!/[a-z]/i.test(candidate)) return false;
  const hasMixedCase = /[a-z]/.test(candidate) && /[A-Z]/.test(candidate);
  const digits = candidate.replaceAll(/\D/g, '').length;
  return digits >= (hasMixedCase ? 1 : 4) || /^[\da-f]{32,}$/i.test(candidate);
}

/**
 * Masks one line, given the delimiter of a literal left open by the previous line, and returns the one it leaves. Each
 * masked fragment is added to `foundFragments` when it is given.
 */
function maskLine(
  line: string,
  initial: string | undefined,
  foundFragments?: string[],
): { text: string; open: string | undefined } {
  let text = '';
  let open = initial;
  let index = 0;
  let plainStart = 0;
  while (index < line.length) {
    if (open !== undefined) {
      const close = findClose(line, index, open);
      const end = close === -1 ? line.length : close;
      if (end > index) foundFragments?.push(line.slice(index, end));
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
    text += maskPlain(line.slice(plainStart, index), foundFragments) + delimiter;
    index += delimiter.length;
    plainStart = index;
    open = delimiter;
  }
  const carried = open !== undefined && MULTI_LINE_DELIMITERS.has(open) ? open : undefined;
  return { text: text + maskPlain(line.slice(plainStart), foundFragments), open: carried };
}

/**
 * Returns `«ip»` for a public IP address, adding it to `foundFragments` when given, and any other candidate as it is.
 */
function maskAddress(candidate: string, foundFragments?: string[]): string {
  if (!isPublicAddress(candidate)) return candidate;
  foundFragments?.push(candidate);
  return '«ip»';
}

/** Returns the mask of a literal's content, or nothing when the content is empty. */
function maskLiteral(length: number): string {
  return length === 0 ? '' : `«str:${length}»`;
}

/**
 * Masks the secret-like values, emails, public IP addresses, and long digit runs in text outside a literal, adding
 * each masked fragment to `foundFragments` when it is given.
 */
function maskPlain(text: string, foundFragments?: string[]): string {
  return text
    .replace(SECRET_ASSIGNMENT, (_match, key: string, value: string) => {
      foundFragments?.push(value);
      return `${key}«value:${value.length}»`;
    })
    .replaceAll(URL_USERINFO, (match, scheme: string) => {
      foundFragments?.push(match.slice(scheme.length, -1));
      return `${scheme}«userinfo»@`;
    })
    .replaceAll(USER_OPTION, (match, option: string) => {
      foundFragments?.push(match.slice(option.length));
      return `${option}«userinfo»`;
    })
    .replaceAll(TOKEN_CANDIDATE, (candidate) => {
      if (!isGenerated(candidate)) return candidate;
      foundFragments?.push(candidate);
      return `«token:${candidate.length}»`;
    })
    .replaceAll(EMAIL, (match, domain: string) => {
      foundFragments?.push(match);
      return `«email@${domain}»`;
    })
    .replaceAll(IPV4_CANDIDATE, (candidate) => maskAddress(candidate, foundFragments))
    .replaceAll(IPV6_CANDIDATE, (candidate) => maskAddress(candidate, foundFragments))
    .replaceAll(DIGIT_RUN, (run) => {
      const digits = run.replaceAll(/\D/g, '').length;
      if (digits < 7) return run;
      foundFragments?.push(run);
      return `«digits:${digits}»`;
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

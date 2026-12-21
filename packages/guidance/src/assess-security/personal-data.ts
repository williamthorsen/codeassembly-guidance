import { lstatSync, readFileSync } from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { isBinary } from './file-kind.ts';
import { buildFinding, type ScanFinding } from './scanners/scanner.ts';
import type { ExportRecord } from './schemas.ts';

/** A maximal run of digits and parenthesized digit groups joined by at most one separator each. */
export const DIGIT_RUN = /(?<![\w+])\+?(?:\(\d+\)|\d)(?:[\s.-]?(?:\(\d+\)|\d))*(?!\w)/g;

/** An email address, whose first group is the domain. */
export const EMAIL = /[\w.%+-]+@([a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,})/gi;

/** A run that may be an IPv4 address, which `isPublicAddress` validates. */
export const IPV4_CANDIDATE = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g;

/** A run that may be an IPv6 address, which `isPublicAddress` validates. */
export const IPV6_CANDIDATE = /(?<![\w:])(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi;

export const PERSONAL_DATA_CLASSES = ['email', 'ip-address', 'payment-card', 'phone'] as const;

export type PersonalDataClass = (typeof PERSONAL_DATA_CLASSES)[number];

/** One match of a class in a line, from `start` up to but not including `end`. */
export interface PersonalDataMatch {
  dataClass: PersonalDataClass;
  start: number;
  end: number;
}

/** The largest file that the scan reads; a larger file is counted as skipped. */
export const MAX_FILE_BYTES = 1024 * 1024;

/** What the scan found: one finding per class per line, and the files that it did not read. */
export interface PersonalDataScan {
  findings: ScanFinding[];
  skippedBinary: number;
  skippedLarge: number;
  skippedLinks: number;
}

/**
 * Scans every exported text file for the selected classes of personal data. A finding records the file, the line, and
 * the class, and never the matched text.
 */
export function scanPersonalData(exported: ExportRecord, classes: readonly PersonalDataClass[]): PersonalDataScan {
  const findings: ScanFinding[] = [];
  let skippedBinary = 0;
  let skippedLarge = 0;
  let skippedLinks = 0;
  for (const file of exported.files) {
    const absolute = path.join(exported.out, file);
    const stats = lstatSync(absolute);
    // A symbolic link can point outside the tree, so the scan never follows one.
    if (stats.isSymbolicLink()) {
      skippedLinks += 1;
      continue;
    }
    if (stats.size > MAX_FILE_BYTES) {
      skippedLarge += 1;
      continue;
    }
    if (isBinary(absolute)) {
      skippedBinary += 1;
      continue;
    }
    const lines = readFileSync(absolute, 'utf8').split('\n');
    for (const [index, line] of lines.entries()) {
      for (const dataClass of findClasses(line, classes)) {
        findings.push(
          buildFinding({ tool: 'personal-data', rule: dataClass, file, startLine: index + 1, endLine: index + 1 }),
        );
      }
    }
  }
  return { findings, skippedBinary, skippedLarge, skippedLinks };
}

/** Parses the `--class` values, all classes when none is given, refusing an unknown class. */
export function parseClasses(values: readonly string[]): PersonalDataClass[] {
  if (values.length === 0) return [...PERSONAL_DATA_CLASSES];
  return values.map((value) => {
    const dataClass = PERSONAL_DATA_CLASSES.find((candidate) => candidate === value);
    if (dataClass === undefined) {
      throw new CommandError(
        'invalid-args',
        `--class expects one of ${PERSONAL_DATA_CLASSES.join(', ')}, got "${value}"`,
      );
    }
    return dataClass;
  });
}

/** Returns whether a candidate is a valid IP address outside the ranges that do not identify a person. */
export function isPublicAddress(candidate: string): boolean {
  return (isIPv4(candidate) || isIPv6(candidate)) && !isReservedAddress(candidate);
}

/** Returns the classes of personal data that `line` contains, in the order given. */
export function findClasses(line: string, classes: readonly PersonalDataClass[]): PersonalDataClass[] {
  return classes.filter((dataClass) => MATCHERS[dataClass](line).length > 0);
}

/**
 * Returns each match of the given classes in `line`, class by class in the order given and by position within a class.
 * Spans of different classes may overlap, such as a digit run that is both a phone and a payment card.
 */
export function findMatches(line: string, classes: readonly PersonalDataClass[]): PersonalDataMatch[] {
  return classes.flatMap((dataClass) => MATCHERS[dataClass](line).map((span) => ({ dataClass, ...span })));
}

// region | Helpers

/** A match's position in a line, from `start` up to but not including `end`. */
interface Span {
  start: number;
  end: number;
}

/** Returns each span of one class in a line, applying the class's validation to every candidate. */
const MATCHERS: Readonly<Record<PersonalDataClass, (line: string) => Span[]>> = {
  email: (line) => collectSpans(line, EMAIL, () => true),
  'ip-address': (line) =>
    [
      ...collectSpans(line, IPV4_CANDIDATE, isPublicAddress),
      ...collectSpans(line, IPV6_CANDIDATE, isPublicAddress),
    ].toSorted((a, b) => a.start - b.start),
  'payment-card': (line) =>
    collectSpans(line, PAYMENT_CARD_CANDIDATE, (candidate) => {
      const digits = candidate.replaceAll(/\D/g, '');
      return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits);
    }),
  phone: (line) =>
    collectSpans(line, DIGIT_RUN, (candidate) => {
      const digits = candidate.replaceAll(/\D/g, '').length;
      return digits >= 10 && digits <= 15 && PHONE_SHAPE.test(candidate);
    }),
};

/** A run of 13 to 19 digits, each optionally followed by a space or a hyphen, that may be a payment card number. */
const PAYMENT_CARD_CANDIDATE = /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g;

/** The grouping of a phone number, checked against a whole digit run so that a part of a longer run never matches. */
const PHONE_SHAPE = /^(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}$/;

/** Returns the span of each match of a global pattern in a line that `isValid` accepts. */
function collectSpans(line: string, pattern: RegExp, isValid: (candidate: string) => boolean): Span[] {
  return line
    .matchAll(pattern)
    .filter((match) => isValid(match[0]))
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .toArray();
}

/**
 * Returns whether an address is in a range that does not identify a person: private, loopback, link-local,
 * unspecified, multicast, broadcast, or reserved for documentation.
 */
function isReservedAddress(address: string): boolean {
  return isIPv4(address) ? isReservedIpv4(address) : isReservedIpv6(address);
}

/** Returns whether an IPv4 address is in a range listed by `isReservedAddress`. */
function isReservedIpv4(address: string): boolean {
  const [a = 0, b = 0, c = 0] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return (
    ['169.254', '192.168'].includes(`${a}.${b}`) || ['192.0.2', '198.51.100', '203.0.113'].includes(`${a}.${b}.${c}`)
  );
}

/** Returns whether an IPv6 address is in a range listed by `isReservedAddress`. */
function isReservedIpv6(address: string): boolean {
  const lower = address.toLowerCase();
  return lower === '::' || lower === '::1' || /^(?:fe[89ab]|f[cdf])/.test(lower) || /^2001:0?db8:/.test(lower);
}

/** Returns whether a digit string passes the Luhn check that payment card numbers satisfy. */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits.at(-1 - index) ?? '0');
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

// endregion | Helpers

import { closeSync, lstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { buildFinding, type ScanFinding } from './scanners/scanner.ts';
import type { ExportRecord } from './schemas.ts';

/** A maximal run of digits and parenthesized digit groups joined by at most one separator each. */
export const DIGIT_RUN = /(?<![\w+])\+?(?:\(\d+\)|\d)(?:[\s.-]?(?:\(\d+\)|\d))*(?!\w)/g;

/** An email address, whose first group is the domain. */
export const EMAIL = /[\w.%+-]+@([a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,})/gi;

export const PERSONAL_DATA_CLASSES = ['email', 'ip-address', 'payment-card', 'phone'] as const;

export type PersonalDataClass = (typeof PERSONAL_DATA_CLASSES)[number];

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

/** Returns the classes of personal data that `line` contains, in the order given. */
export function findClasses(line: string, classes: readonly PersonalDataClass[]): PersonalDataClass[] {
  return classes.filter((dataClass) => DETECTORS[dataClass](line));
}

// region | Helpers

/** The grouping of a phone number, checked against a whole digit run so that a part of a longer run never matches. */
const PHONE_SHAPE = /^(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}$/;

const DETECTORS: Readonly<Record<PersonalDataClass, (line: string) => boolean>> = {
  email: (line) => new RegExp(EMAIL.source, 'i').test(line),
  'ip-address': (line) => [...findIpv4(line), ...findIpv6(line)].some((address) => !isReservedAddress(address)),
  'payment-card': (line) =>
    line.matchAll(/(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g).some((match) => {
      const digits = match[0].replaceAll(/\D/g, '');
      return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits);
    }),
  phone: (line) =>
    line.matchAll(DIGIT_RUN).some((match) => {
      const digits = match[0].replaceAll(/\D/g, '').length;
      return digits >= 10 && digits <= 15 && PHONE_SHAPE.test(match[0]);
    }),
};

/** Returns the IPv4 addresses in `line`. */
function findIpv4(line: string): string[] {
  return line
    .matchAll(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g)
    .map((match) => match[0])
    .filter((candidate) => isIPv4(candidate))
    .toArray();
}

/** Returns the IPv6 addresses in `line`. */
function findIpv6(line: string): string[] {
  return line
    .matchAll(/(?<![\w:])(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi)
    .map((match) => match[0])
    .filter((candidate) => isIPv6(candidate))
    .toArray();
}

/** Returns whether a file contains a NUL byte in its first 8 KiB. */
function isBinary(file: string): boolean {
  const buffer = Buffer.alloc(8192);
  const descriptor = openSync(file, 'r');
  try {
    const read = readSync(descriptor, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, read).includes(0);
  } finally {
    closeSync(descriptor);
  }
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

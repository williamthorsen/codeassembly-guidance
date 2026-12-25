/**
 * The flags of the customer-insights helper's commands, and the parsers that turn their values into the types that
 * commands take.
 */

import { describeError } from '@williamthorsen/toolbelt.errors';

import { CommandError } from '../assess-security/command-error.ts';
import { scanFlags } from '../lib/parse-flags.ts';
import { FILE_KINDS, type FileKind } from './file-kinds.ts';

/** Scans the command's flags, refusing a positional argument and a repeated single-value flag. */
export function parseFlags(argv: readonly string[]): ParsedFlags {
  let scanned;
  try {
    scanned = scanFlags(
      argv,
      FLAG_NAMES.map((name) => ({ name, takesValue: !BOOLEAN_FLAGS.has(name) })),
    );
  } catch (error) {
    throw new CommandError('invalid-args', describeError(error));
  }
  if (scanned.positionals.length > 0) {
    throw new CommandError('invalid-args', `unexpected argument "${scanned.positionals[0]}"`);
  }
  const flags = new Map<FlagName, string[]>();
  for (const flag of scanned.flags) {
    const values = flags.get(flag.name) ?? [];
    if (values.length > 0 && !REPEATABLE_FLAGS.has(flag.name)) {
      throw new CommandError('invalid-args', `--${flag.name} may be given once`);
    }
    values.push(flag.value ?? '');
    flags.set(flag.name, values);
  }
  return flags;
}

/** Parses `--kind` as a file kind. */
export function parseKind(value: string): FileKind {
  const kind = Object.keys(FILE_KINDS).find((candidate): candidate is FileKind => candidate === value);
  if (kind === undefined) {
    throw new CommandError(
      'invalid-args',
      `--kind expects one of ${Object.keys(FILE_KINDS).join(', ')}, got "${value}"`,
    );
  }
  return kind;
}

/** Parses `--round` as a positive integer. */
export function parseRound(flags: ParsedFlags): number {
  const value = readRequired(flags, 'round');
  const round = Number(value);
  if (!Number.isSafeInteger(round) || round < 1) {
    throw new CommandError('invalid-args', `--round expects a positive integer, got "${value}"`);
  }
  return round;
}

/** Reads a flag's single value, refusing its absence. */
export function readRequired(flags: ParsedFlags, name: FlagName): string {
  const value = flags.get(name)?.[0];
  if (value === undefined || value === '') throw new CommandError('invalid-args', `--${name} is required`);
  return value;
}

export type FlagName = (typeof FLAG_NAMES)[number];

export type ParsedFlags = ReadonlyMap<FlagName, readonly string[]>;

// region | Helpers

const BOOLEAN_FLAGS: ReadonlySet<FlagName> = new Set(['accept-untestable', 'accept-visible']);

const FLAG_NAMES = [
  'accept-untestable',
  'accept-visible',
  'batch-size',
  'brief',
  'by',
  'event',
  'file',
  'from',
  'join',
  'kind',
  'pilot-size',
  'round',
  'run-dir',
  'sample-size',
  'seed',
  'shared-size',
  'source',
  'stage',
  'template',
  'ticket-dir',
  'to',
] as const;

const REPEATABLE_FLAGS: ReadonlySet<FlagName> = new Set(['join']);

// endregion | Helpers

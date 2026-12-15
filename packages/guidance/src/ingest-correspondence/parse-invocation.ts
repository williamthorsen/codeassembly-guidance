import { type FlagSpec, type MatchedFlag, scanFlags } from '../lib/parse-flags.ts';

/** A parsed invocation: the subcommand, its value flags (each a list, in order), and whether `--shared` was given. */
export interface ParsedInvocation {
  subcommand: Subcommand;
  values: Map<string, string[]>;
  /** Whether `--no-terms` declared that the message does not state any term, requirement, or instruction. */
  noTerms: boolean;
  shared: boolean;
}

const SUBCOMMANDS = ['feeds', 'status', 'write-source', 'write-assertion'] as const;
export type Subcommand = (typeof SUBCOMMANDS)[number];

const FLAG_SPECS: readonly FlagSpec[] = [
  { name: 'author', takesValue: true },
  { name: 'date', takesValue: true },
  { name: 'diataxis', takesValue: true },
  { name: 'feed', takesValue: true },
  { name: 'folder', takesValue: true },
  { name: 'id', takesValue: true },
  { name: 'no-terms', takesValue: false },
  { name: 'quote', takesValue: true },
  { name: 'recipient', takesValue: true },
  { name: 'shared', takesValue: false },
  { name: 'source', takesValue: true },
  { name: 'tags', takesValue: true },
  { name: 'title', takesValue: true },
];

/** The value flags that may repeat, each use adding one value. */
const REPEATABLE = new Set(['id', 'recipient']);

/** The flags that each subcommand accepts, and those that it requires. */
const SUBCOMMAND_FLAGS: Record<Subcommand, { accepts: readonly string[]; requires: readonly string[] }> = {
  feeds: { accepts: [], requires: [] },
  status: { accepts: ['feed', 'id'], requires: ['feed', 'id'] },
  'write-source': {
    accepts: ['feed', 'id', 'date', 'author', 'recipient', 'title', 'no-terms', 'shared'],
    requires: ['feed', 'id', 'date', 'author'],
  },
  'write-assertion': {
    accepts: ['feed', 'source', 'quote', 'title', 'diataxis', 'folder', 'tags', 'shared'],
    requires: ['feed', 'source', 'quote', 'title'],
  },
};

/** Parses argv into a subcommand and its flags, throwing on an unknown, missing, misplaced, or repeated flag. */
export function parseInvocation(argv: readonly string[]): ParsedInvocation {
  const [first, ...rest] = argv;
  if (first === undefined || !isSubcommand(first)) {
    throw new Error(`expected a subcommand: ${SUBCOMMANDS.join(', ')}`);
  }
  const { positionals, flags } = scanFlags(rest, FLAG_SPECS);
  if (positionals.length > 0) {
    throw new Error(`unexpected argument: ${positionals.join(' ')}`);
  }
  const { accepts, requires } = SUBCOMMAND_FLAGS[first];
  const values = new Map<string, string[]>();
  let noTerms = false;
  let shared = false;
  for (const flag of flags) {
    if (!accepts.includes(flag.name)) {
      throw new Error(`${first} does not take --${flag.name}`);
    }
    if (flag.name === 'shared') {
      shared = true;
      continue;
    }
    if (flag.name === 'no-terms') {
      noTerms = true;
      continue;
    }
    collectValue(values, flag);
  }
  for (const [name, list] of values) {
    if (list.length > 1 && !REPEATABLE.has(name)) {
      throw new Error(`--${name} may be given only once`);
    }
  }
  const missing = requires.filter((name) => !values.has(name));
  if (missing.length > 0) {
    throw new Error(`${first} requires ${missing.map((name) => `--${name}`).join(', ')}`);
  }
  return { subcommand: first, values, noTerms, shared };
}

/** Returns the single value of a required flag, which `parseInvocation` has already checked. */
export function single(parsed: ParsedInvocation, name: string): string {
  const value = parsed.values.get(name)?.[0];
  if (value === undefined) {
    throw new Error(`missing --${name}`);
  }
  return value;
}

// region | Helpers

/** Appends a matched value flag's value to its list. */
function collectValue(values: Map<string, string[]>, flag: MatchedFlag): void {
  if (flag.value === null || flag.value === '') {
    throw new Error(`--${flag.name} requires a value`);
  }
  values.set(flag.name, [...(values.get(flag.name) ?? []), flag.value]);
}

/** Reports whether a token names a subcommand. */
function isSubcommand(token: string): token is Subcommand {
  return SUBCOMMANDS.some((subcommand) => subcommand === token);
}

// endregion | Helpers

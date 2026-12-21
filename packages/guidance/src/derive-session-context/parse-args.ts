/** Parses the session-context deriver's argv: the manifest flags, and the read-only `ticket-id` subcommand. */
import type { DiffBaseMutation } from './resolve-diff-base.ts';

/** The manifest fields written by the mutation flags, and the ones that the default-branch invariant governs. */
export const STORED_URL_FIELDS = ['ticket_url', 'pr_url'] as const;

export type StoredUrlField = (typeof STORED_URL_FIELDS)[number];

/** A request to set or clear one stored URL field. */
export interface ManifestMutation {
  readonly field: StoredUrlField;
  readonly value: string | null;
}

/** The parsed argv; `command` is set for the read-only `ticket-id` subcommand alone. */
export interface ParsedArgs {
  readonly command?: 'ticket-id';
  readonly branch: string | null;
  readonly cwd: string | null;
  readonly diffBase: DiffBaseMutation | undefined;
  readonly home: string | null;
  readonly mutations: readonly ManifestMutation[];
}

/** Parses the CLI's argv, throwing on an unknown flag, a missing value, or a manifest flag given to `ticket-id`. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  if (argv[0] !== 'ticket-id') {
    return parseFlags(argv);
  }
  const flags = parseFlags(argv.slice(1));
  if (flags.mutations.length > 0 || flags.diffBase !== undefined) {
    throw new Error('ticket-id takes only --branch, --cwd, and --home');
  }
  return { command: 'ticket-id', ...flags };
}

/** Parses the manifest flags, throwing on an unknown flag or a missing value. */
function parseFlags(argv: readonly string[]): ParsedArgs {
  let branch: string | null = null;
  let cwd: string | null = null;
  let diffBase: DiffBaseMutation | undefined;
  let home: string | null = null;
  const mutations: ManifestMutation[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }
    if (arg === '--branch') {
      branch = consumeValue(argv, i, '--branch');
      i += 1;
    } else if (arg.startsWith('--branch=')) {
      branch = arg.slice('--branch='.length);
    } else if (arg === '--cwd') {
      cwd = consumeValue(argv, i, '--cwd');
      i += 1;
    } else if (arg.startsWith('--cwd=')) {
      cwd = arg.slice('--cwd='.length);
    } else if (arg === '--home') {
      home = consumeValue(argv, i, '--home');
      i += 1;
    } else if (arg.startsWith('--home=')) {
      home = arg.slice('--home='.length);
    } else if (arg === '--set-ticket-url') {
      mutations.push({ field: 'ticket_url', value: consumeValue(argv, i, '--set-ticket-url') });
      i += 1;
    } else if (arg.startsWith('--set-ticket-url=')) {
      mutations.push({ field: 'ticket_url', value: arg.slice('--set-ticket-url='.length) });
    } else if (arg === '--set-pr-url') {
      mutations.push({ field: 'pr_url', value: consumeValue(argv, i, '--set-pr-url') });
      i += 1;
    } else if (arg.startsWith('--set-pr-url=')) {
      mutations.push({ field: 'pr_url', value: arg.slice('--set-pr-url='.length) });
    } else
      switch (arg) {
        case '--clear-ticket-url':
          mutations.push({ field: 'ticket_url', value: null });

          break;
        case '--clear-pr-url':
          mutations.push({ field: 'pr_url', value: null });

          break;
        case '--clear-diff-base':
          diffBase = { value: null };

          break;
        case '--set-diff-base':
          diffBase = { value: consumeValue(argv, i, '--set-diff-base') };
          i += 1;

          break;
        default:
          if (arg.startsWith('--set-diff-base=')) {
            diffBase = { value: arg.slice('--set-diff-base='.length) };
          } else {
            throw new Error(`unknown argument: ${arg}`);
          }
      }
  }
  return { branch, cwd, diffBase, home, mutations };
}

/** Reads the value following a space-delimited flag at `index`. Throws when missing. */
function consumeValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

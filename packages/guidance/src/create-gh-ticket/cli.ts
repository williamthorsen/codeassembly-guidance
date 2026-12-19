/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
// CLI entry point for the create-gh-ticket helper: creates a GitHub issue, applies its relationships, and posts a
// comment on it, one subcommand per part of the ticket-creation delegate.

import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { readBody } from '../check-public-references/read-body.ts';
import { isRepoName, readOriginUrl } from '../check-public-references/resolve-target.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, type MatchedFlag, scanFlags } from '../lib/parse-flags.ts';
import { runGh } from '../shared/gh.ts';
import { createIssue } from './create-issue.ts';
import type { GuardDeps } from './guard-text.ts';
import type { PartOutcome } from './part-outcome.ts';
import { postComment } from './post-comment.ts';
import { relateIssue } from './relate-issue.ts';
import { parseIssueNumber } from './ticket-id.ts';

const PROGRAM = 'create-gh-ticket';

const USAGE = `usage:
  create-gh-ticket create --title <text> --body-file <path> [--label <name>]... [--ref-prefix <prefix>]
                          [--repo <owner>/<name>]
  create-gh-ticket relate --ticket-id <id> [--ref-prefix <prefix>] [--parent <ref>] [--blocked-by <refs>]
                          [--blocking <refs>] [--repo <owner>/<name>]
  create-gh-ticket comment --ticket-id <id> [--ref-prefix <prefix>] --body-file <path> [--repo <owner>/<name>]

Performs one part of GitHub ticket creation and prints its result as one JSON object on stdout. <repo> defaults to
the repository of the working directory. <path> is absolute. <prefix> is the project's ticket reference prefix: The
ticket ID is the issue number under '#' or an empty prefix, and the prefix followed by the number otherwise. <refs> is
one reference or several separated by commas, each an issue number, a '#'-prefixed number, or a URL.

create and comment first check the text for references to repositories that GitHub does not report as public, as
check-public-references does, and write nothing when a public target would receive one.

create runs 'gh issue create' once, with every label given. It does not create a label: gh fails on a label that the
repository lacks, and create then returns create-failed.
  exit 0  {"ticketId", "number", "url", "labelsSkipped": []}
          labelsSkipped is always empty, because gh applies every label or creates nothing.
  exit 1  {"refused": [<owner>/<name>]}: the check refused, with a line per reference on stderr; nothing was created.
          {"fallback": "target-unreadable" | "create-failed", "warning"}: nothing was created.
          {"number": null, "url": null, "rawOutput", ...}: gh did not print the issue's URL. The issue may exist, so
          never run create again.

relate runs 'gh issue edit' once with every relationship given, or not at all when none is given.
  exit 0  {"applied": [{"relationship", "target"}], "skipped": [{"relationship", "target", "reason"}]}
          relationship is parent, blocked-by, or blocking. A failed call skips every target, with gh's error.

comment runs 'gh issue comment' once.
  exit 0  {"posted": true}, or {"posted": false, "skipped": <reason>} when the check could not run or gh failed.
  exit 1  {"refused": [<owner>/<name>]}: the check refused; nothing was posted.

Every subcommand exits 2 on a usage error, a missing or empty body file included, before any gh call. Requires gh
2.94 or later.

Example: create-gh-ticket create --title "Fix the parser" --body-file /tmp/body.md --label fix --ref-prefix "#"`;

const COMMON_FLAGS = [
  { name: 'help', aliases: ['h'], takesValue: false },
  { name: 'ref-prefix', takesValue: true },
  { name: 'repo', takesValue: true },
] as const satisfies readonly FlagSpec[];

const FLAGS = {
  comment: [...COMMON_FLAGS, { name: 'body-file', takesValue: true }, { name: 'ticket-id', takesValue: true }],
  create: [
    ...COMMON_FLAGS,
    { name: 'body-file', takesValue: true },
    { name: 'label', takesValue: true },
    { name: 'title', takesValue: true },
  ],
  relate: [
    ...COMMON_FLAGS,
    { name: 'blocked-by', takesValue: true },
    { name: 'blocking', takesValue: true },
    { name: 'parent', takesValue: true },
    { name: 'ticket-id', takesValue: true },
  ],
} as const satisfies Record<string, readonly FlagSpec[]>;

/** What the entry point writes and the exit code that it sets. */
export interface CommandOutput {
  exitCode: number;
  stderr: string;
  stdout: string;
}

/**
 * Parses argv, runs the subcommand that it names, and returns the output: the part's result as JSON on stdout, its
 * diagnostics on stderr, and its exit code, or exit 2 with the usage text on a usage error.
 */
export async function runCommand(argv: readonly string[], deps: GuardDeps): Promise<CommandOutput> {
  let outcome: PartOutcome | undefined;
  try {
    outcome = await runPart(argv, deps);
  } catch (error) {
    return { exitCode: 2, stderr: `${PROGRAM}: ${describeError(error)}\n${USAGE}\n`, stdout: '' };
  }
  if (outcome === undefined) {
    return { exitCode: 0, stderr: '', stdout: `${USAGE}\n` };
  }
  return { exitCode: outcome.exitCode, stderr: outcome.stderr, stdout: `${JSON.stringify(outcome.output, null, 2)}\n` };
}

/** Runs the command named by `process.argv` and writes its output. */
async function main(): Promise<void> {
  const output = await runCommand(process.argv.slice(2), { gh: runGh, readOriginUrl });
  process.stdout.write(output.stdout);
  process.stderr.write(output.stderr);
  process.exit(output.exitCode);
}

if (isEntryPoint(import.meta.url, PROGRAM)) {
  await main();
}

// region | Helpers

/** The flags of one invocation, in the order given. */
type Flags = readonly MatchedFlag[];

/** Reports whether `value` names a subcommand. */
function isSubcommand(value: string): value is keyof typeof FLAGS {
  return Object.hasOwn(FLAGS, value);
}

/** Returns every value given for the flag `name`, in order. */
function listValues(flags: Flags, name: string): string[] {
  return flags.filter((flag) => flag.name === name).map((flag) => flag.value ?? '');
}

/** Reads `--body-file` and the file that it names. Throws when the path is relative or the file is missing or empty. */
async function readBodyFile(flags: Flags): Promise<{ body: string; bodyFile: string }> {
  const bodyFile = requireValue(flags, 'body-file');
  if (!path.isAbsolute(bodyFile)) {
    throw new Error(`--body-file takes an absolute path, not ${bodyFile}`);
  }
  return { body: await readBody(bodyFile), bodyFile };
}

/** Reads the issue number from `--ticket-id` and `--ref-prefix`. */
function readIssueNumber(flags: Flags): number {
  return parseIssueNumber(requireValue(flags, 'ticket-id'), readValue(flags, 'ref-prefix') ?? '');
}

/** Reads `--repo`. Throws when it does not have the `<owner>/<name>` form. */
function readRepo(flags: Flags): string | undefined {
  const repo = readValue(flags, 'repo');
  if (repo !== undefined && !isRepoName(repo)) {
    throw new Error(`--repo takes <owner>/<name>, not ${repo}`);
  }
  return repo;
}

/** Returns the value of the flag `name`, or `undefined` when it is absent. Throws when it is given twice. */
function readValue(flags: Flags, name: string): string | undefined {
  const values = listValues(flags, name);
  if (values.length > 1) {
    throw new Error(`--${name} may be given once`);
  }
  return values[0];
}

/** Returns the value of the flag `name`. Throws when it is absent or empty. */
function requireValue(flags: Flags, name: string): string {
  const value = readValue(flags, name);
  if (value === undefined || value.trim() === '') {
    throw new Error(`--${name} is required`);
  }
  return value;
}

/** Runs the subcommand that argv names, or returns `undefined` for a request for help. Throws on a usage error. */
async function runPart(argv: readonly string[], deps: GuardDeps): Promise<PartOutcome | undefined> {
  const [subcommand, ...rest] = argv;
  if (subcommand === undefined) {
    throw new Error('missing subcommand');
  }
  if (subcommand === '--help' || subcommand === '-h') {
    return undefined;
  }
  if (!isSubcommand(subcommand)) {
    throw new Error(`unknown subcommand '${subcommand}'`);
  }

  const scan = scanFlags(rest, FLAGS[subcommand]);
  if (scan.flags.some((flag) => flag.name === 'help')) {
    return undefined;
  }
  if (scan.positionals.length > 0) {
    throw new Error(`unexpected argument: ${scan.positionals.join(' ')}`);
  }
  const { flags } = scan;
  const repo = readRepo(flags);

  switch (subcommand) {
    case 'comment':
      return postComment({ ...(await readBodyFile(flags)), number: readIssueNumber(flags), repo }, deps);
    case 'create':
      return createIssue(
        {
          ...(await readBodyFile(flags)),
          labels: listValues(flags, 'label'),
          refPrefix: readValue(flags, 'ref-prefix') ?? '',
          repo,
          title: requireValue(flags, 'title'),
        },
        deps,
      );
    case 'relate':
      return relateIssue(
        {
          blockedBy: readValue(flags, 'blocked-by'),
          blocking: readValue(flags, 'blocking'),
          number: readIssueNumber(flags),
          parent: readValue(flags, 'parent'),
          repo,
        },
        deps.gh,
      );
  }
}

// endregion | Helpers

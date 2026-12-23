/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
// CLI entry point for the list-directive-skills helper: prints the deployed skills to which a ticket's directive
// routes.

import { homedir } from 'node:os';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type FlagSpec, scanFlags } from '../lib/parse-flags.ts';
import { realGit } from '../shared/git.ts';
import { type DirectiveSkills, listDirectiveSkills } from './directive-skills.ts';

const FLAGS = [
  { name: 'harness-dir', takesValue: true },
  { name: 'help', takesValue: false },
] as const satisfies readonly FlagSpec[];

const HELP = `usage: list-directive-skills --harness-dir <path>

Prints, as JSON, the deployed skills whose frontmatter declares \`publishes-branch: false\`. start-ticket routes a
ticket's directive only to one of them. A skill that is deployed in more than one scope is listed only when every
copy declares it, because the harness decides which copy runs.

options:
  --harness-dir <path>  A harness directory that contains \`skills/\`, such as ~/.claude. The directory of the same
                        name in the working tree's root and in the home directory are searched too.
  -h, --help            Print this help.

output:
  skills      The declaring skills, each with its name and the path of its SKILL.md.
  searched    The skills directories that were searched.
  unreadable  Each SKILL.md whose frontmatter could not be read.

example:
  list-directive-skills --harness-dir ~/.claude
`;

/** Parses argv and runs the scan, or returns the help text. Throws a `UsageError` on a malformed invocation. */
export function runCommand(argv: readonly string[]): DirectiveSkills | string {
  // Answer a request for help before validating anything else.
  if (argv.includes('--help') || argv.includes('-h')) {
    return HELP;
  }

  let scanned: ReturnType<typeof scanFlags<(typeof FLAGS)[number]['name']>>;
  try {
    scanned = scanFlags(argv, FLAGS);
  } catch (error) {
    throw new UsageError(`${describeError(error)}; run list-directive-skills --help for the usage`);
  }
  if (scanned.positionals.length > 0) {
    throw new UsageError(`unexpected argument: ${scanned.positionals.join(' ')}; only --harness-dir is accepted`);
  }
  const harnessDirs = scanned.flags.filter((flag) => flag.name === 'harness-dir').map((flag) => flag.value ?? '');
  const [harnessDir, ...extraDirs] = harnessDirs;
  if (harnessDir === undefined || harnessDir === '') {
    throw new UsageError('--harness-dir is required, as in --harness-dir ~/.claude');
  }
  if (extraDirs.length > 0) {
    throw new UsageError('--harness-dir may be given only once');
  }

  const topLevel = realGit.findTopLevel(process.cwd());
  return listDirectiveSkills({
    harnessDir,
    home: homedir(),
    projectRoot: 'root' in topLevel ? topLevel.root : undefined,
  });
}

/** Runs the scan named by `process.argv`, writing the JSON result to stdout and every diagnostic to stderr. */
function main(): void {
  try {
    const result = runCommand(process.argv.slice(2));
    process.stdout.write(typeof result === 'string' ? result : `${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`list-directive-skills: ${describeError(error)}\n`);
    process.exit(error instanceof UsageError ? 2 : 1);
  }
}

// region | Helpers

/** A mistake in the invocation, which exits 2. */
class UsageError extends Error {
  override name = 'UsageError';
}

// endregion | Helpers

if (isEntryPoint(import.meta.url, 'list-directive-skills')) {
  main();
}

/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { scanFlags } from '../lib/parse-flags.ts';
import {
  type CloneContext,
  isPrepared,
  type PrepareFailure,
  type PrepareResult,
  readInventory,
} from './clone-context.ts';
import { type CloneGit, realCloneGit } from './clone-git.ts';
import { runApply } from './run-apply.ts';
import { runCodeassemblySync, runSync, type SyncRun } from './run-sync.ts';
import { runVerify } from './run-verify.ts';

const SUBCOMMANDS = ['apply', 'inventory', 'sync', 'verify'] as const;

type Subcommand = (typeof SUBCOMMANDS)[number];

/** Executes the helper from `process.argv` and writes the JSON result to stdout. */
async function main(): Promise<void> {
  try {
    const result = await runPrepare({ argv: process.argv.slice(2), cwd: process.cwd() });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`prepare-client-clone: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'prepare-client-clone')) {
  await main();
}

/**
 * Runs one subcommand against the clone that `--clone` names. Every recoverable failure becomes a structured
 * `{ ok: false, ... }` result; a system failure propagates to `main`.
 *
 * @internal - Exported to allow testing.
 */
export async function runPrepare(input: {
  argv: readonly string[];
  cwd: string;
  git?: CloneGit;
  home?: string;
  pathDirs?: readonly string[];
  runSync?: (cloneDir: string) => SyncRun;
}): Promise<PrepareResult> {
  const git = input.git ?? realCloneGit;
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(input.argv);
  } catch (error) {
    return { ok: false, error: 'invalid-args', message: describeError(error) };
  }

  const cloneDir = path.resolve(input.cwd, parsed.clone);
  const cloneFailure = checkClone(git, cloneDir, parsed.subcommand !== 'verify');
  if (cloneFailure !== undefined) {
    return cloneFailure;
  }
  const context: CloneContext = {
    git,
    cloneDir,
    cwd: input.cwd,
    home: input.home ?? os.homedir(),
    pathDirs: input.pathDirs ?? (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean),
  };

  switch (parsed.subcommand) {
    case 'inventory':
      return { ok: true, clone: cloneDir, prepared: isPrepared(context), inventory: readInventory(context) };
    case 'apply':
      if (parsed.kb === undefined || parsed.classification === undefined) {
        return { ok: false, error: 'invalid-args', message: 'apply requires --kb <name> and --classification <file>' };
      }
      return runApply(context, {
        kb: parsed.kb,
        classification: parsed.classification,
        ...(parsed.kbHome !== undefined && { kbHome: parsed.kbHome }),
      });
    case 'sync':
      return runSync(context, input.runSync ?? runCodeassemblySync);
    case 'verify':
      return runVerify(context);
    default: {
      const _exhaustive: never = parsed.subcommand;
      throw new Error(`unhandled subcommand: ${String(_exhaustive)}`);
    }
  }
}

// region | Helpers

/** The parsed invocation. */
interface ParsedArgs {
  subcommand: Subcommand;
  clone: string;
  kb?: string;
  classification?: string;
  /** The home directory whose `kb.yaml` registry resolves `--kb`; a seam for tests. */
  kbHome?: string;
}

/** Refuses a path that is not the root of a work tree, and, when `requireClean`, a tree with any change. */
function checkClone(git: CloneGit, cloneDir: string, requireClean: boolean): PrepareFailure | undefined {
  const topLevel = git.findTopLevel(cloneDir);
  if (topLevel === undefined || realpath(topLevel) !== realpath(cloneDir)) {
    return { ok: false, error: 'not-a-clone', message: `${cloneDir} is not the root of a git work tree` };
  }
  if (!requireClean) return;
  const status = git.listStatus(cloneDir);
  if (status.length > 0) {
    return {
      ok: false,
      error: 'dirty-tree',
      message: 'the clone has changes; prepare it from a clean tree, so that every local file is visible as its own',
      details: { status },
    };
  }
  return;
}

/** Returns whether a positional names one of the helper's subcommands. */
function isSubcommand(value: string | undefined): value is Subcommand {
  return SUBCOMMANDS.some((name) => name === value);
}

/** Parses the subcommand and its flags, throwing on a missing `--clone` or an unknown subcommand. */
function parseArgs(argv: readonly string[]): ParsedArgs {
  const { positionals, flags } = scanFlags(argv, [
    { name: 'classification', takesValue: true },
    { name: 'clone', takesValue: true },
    { name: 'kb', takesValue: true },
    { name: 'kb-home', takesValue: true },
  ]);
  const [subcommand, ...extra] = positionals;
  if (!isSubcommand(subcommand) || extra.length > 0) {
    throw new Error(`expected one subcommand: ${SUBCOMMANDS.join(', ')}`);
  }
  function readValue(name: string): string | undefined {
    return flags.findLast((flag) => flag.name === name)?.value ?? undefined;
  }
  const clone = readValue('clone');
  if (clone === undefined) {
    throw new Error('--clone <path> is required');
  }
  const kb = readValue('kb');
  const classification = readValue('classification');
  const kbHome = readValue('kb-home');
  return {
    subcommand,
    clone,
    ...(kb !== undefined && { kb }),
    ...(classification !== undefined && { classification }),
    ...(kbHome !== undefined && { kbHome }),
  };
}

/** Resolves symlinks in a directory path, or returns it unchanged when it does not exist. */
function realpath(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

// endregion | Helpers

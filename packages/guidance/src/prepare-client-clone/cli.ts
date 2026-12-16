/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { formatKbResolutionFailure } from '../kb-shared/format-kb-resolution-failure.ts';
import { resolveWritableKb } from '../kb-shared/resolve-writable-kb.ts';
import { isEntryPoint } from '../lib/is-entry-point.ts';
import { scanFlags } from '../lib/parse-flags.ts';
import { isEnoent } from '../lib/type-guards.ts';
import { type CloneGit, realCloneGit } from './clone-git.ts';
import { deriveDenyRules, parseClassification } from './deny-rules.ts';
import { buildInventory, type Inventory } from './inventory.ts';
import {
  mergeCodeassemblyLocal,
  mergeExcludes,
  mergeKbBinding,
  mergeSettings,
  type OwnedState,
  parseState,
  serializeState,
} from './merge-local-files.ts';

/** A structured failure, printed as the helper's result. */
export interface PrepareFailure {
  ok: false;
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Any result that the helper prints. */
export type PrepareResult = ({ ok: true } & Record<string, unknown>) | PrepareFailure;

/** The outcome of running `codeassembly sync` in the clone. */
export interface SyncRun {
  status: number | null;
  stderr: string;
  missing: boolean;
}

/** The files that `apply` writes into the clone, relative to its root. */
export const LOCAL_FILES = {
  codeassemblyLocal: '.agents/codeassembly.local.yaml',
  kbBinding: '.agents/kb.yaml',
  settings: '.claude/settings.local.json',
  state: '.agents/prepare-client-clone.json',
} as const;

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
  const context: Context = {
    git,
    cloneDir,
    cwd: input.cwd,
    home: input.home ?? os.homedir(),
    pathDirs: input.pathDirs ?? (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean),
  };

  switch (parsed.subcommand) {
    case 'inventory':
      return {
        ok: true,
        clone: cloneDir,
        prepared: existsSync(path.join(cloneDir, LOCAL_FILES.state)),
        inventory: readInventory(context),
      };
    case 'apply':
      return runApply(context, parsed);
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

/** The clone and the machine paths that every subcommand reads. */
interface Context {
  git: CloneGit;
  cloneDir: string;
  cwd: string;
  home: string;
  pathDirs: readonly string[];
}

/** The parsed invocation. */
interface ParsedArgs {
  subcommand: Subcommand;
  clone: string;
  kb?: string;
  classification?: string;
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

/** Lists the exclude lines that the files written by `apply` need: one per file that the client's rules do not ignore. */
function listDesiredExcludes(context: Context, state: OwnedState): string[] {
  return Object.values(LOCAL_FILES)
    .map((file) => `/${file}`)
    .filter((line) => state.excludes.includes(line) || !context.git.isIgnored(context.cloneDir, line.slice(1)));
}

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
  const value = (name: string): string | undefined => flags.findLast((flag) => flag.name === name)?.value ?? undefined;
  const clone = value('clone');
  if (clone === undefined) {
    throw new Error('--clone <path> is required');
  }
  const parsed: ParsedArgs = { subcommand, clone };
  const kb = value('kb');
  const classification = value('classification');
  const kbHome = value('kb-home');
  if (subcommand === 'apply' && (kb === undefined || classification === undefined)) {
    throw new Error('apply requires --kb <name> and --classification <file>');
  }
  return {
    ...parsed,
    ...(kb !== undefined && { kb }),
    ...(classification !== undefined && { classification }),
    ...(kbHome !== undefined && { kbHome }),
  };
}

function readInventory(context: Context): Inventory {
  return buildInventory({
    cloneDir: context.cloneDir,
    files: context.git.listFiles(context.cloneDir),
    ignoredFiles: context.git.listIgnoredFiles(context.cloneDir),
    gitHooksDir: context.git.findGitPath(context.cloneDir, 'hooks'),
    home: context.home,
    pathDirs: context.pathDirs,
  });
}

function readLocal(context: Context, file: string): string | undefined {
  const absolute = path.join(context.cloneDir, file);
  return existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined;
}

function readState(context: Context): { ok: true; state: OwnedState } | PrepareFailure {
  return parseState(readLocal(context, LOCAL_FILES.state));
}

function realpath(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

/**
 * Writes the deny rules, the sandbox grant, the conduct collection, and the KB binding, and excludes each file. The
 * KB and the classification are checked, and every target is checked to be untracked, before anything is written.
 */
async function runApply(context: Context, parsed: ParsedArgs): Promise<PrepareResult> {
  const requested = parsed.kb;
  if (requested === undefined) {
    return { ok: false, error: 'invalid-args', message: 'apply requires --kb <name>' };
  }
  const resolved = await resolveWritableKb({
    startDir: context.cwd,
    explicitKb: requested,
    ...(parsed.kbHome !== undefined && { home: parsed.kbHome }),
  });
  if (!resolved.ok) {
    return { ok: false, error: resolved.reason, message: formatKbResolutionFailure(resolved) };
  }
  const kb = { name: resolved.kb.name ?? requested, path: resolved.kb.path };

  let classificationValue: unknown;
  try {
    classificationValue = JSON.parse(readFileSync(path.resolve(context.cwd, parsed.classification ?? ''), 'utf8'));
  } catch (error) {
    return { ok: false, error: 'invalid-classification', message: describeError(error) };
  }
  const inventory = readInventory(context);
  const classification = parseClassification(classificationValue, inventory.entryPoints);
  if (!classification.ok) {
    return classification;
  }

  const tracked = Object.values(LOCAL_FILES).filter((file) => context.git.isTracked(context.cloneDir, file));
  if (tracked.length > 0) {
    return {
      ok: false,
      error: 'tracked-target',
      message: 'the client tracks a file that the skill would write; it is left unchanged',
      details: { tracked },
    };
  }
  const stateOutcome = readState(context);
  if (!stateOutcome.ok) {
    return stateOutcome;
  }
  const state = stateOutcome.state;

  const settings = mergeSettings({
    text: readLocal(context, LOCAL_FILES.settings),
    owned: state,
    denyRules: deriveDenyRules(inventory.entryPoints, classification.classes),
    allowWrite: [kb.path],
  });
  const codeassemblyLocal = mergeCodeassemblyLocal(readLocal(context, LOCAL_FILES.codeassemblyLocal));
  const kbBinding = mergeKbBinding({ text: readLocal(context, LOCAL_FILES.kbBinding), owned: state.kb, kb });
  if (!settings.ok) return settings;
  if (!codeassemblyLocal.ok) return codeassemblyLocal;
  if (!kbBinding.ok) return kbBinding;

  const excludePath = context.git.findGitPath(context.cloneDir, 'info/exclude');
  const excludes = mergeExcludes({
    text: existsSync(excludePath) ? readFileSync(excludePath, 'utf8') : undefined,
    owned: state.excludes,
    desired: listDesiredExcludes(context, state),
  });
  const nextState: OwnedState = {
    version: 1,
    kb,
    denyRules: settings.deny.owned,
    allowWrite: settings.allowWrite.owned,
    excludes: excludes.owned,
    syncExcludes: state.syncExcludes,
  };

  writeLocal(context, LOCAL_FILES.settings, settings.text);
  writeLocal(context, LOCAL_FILES.codeassemblyLocal, codeassemblyLocal.text);
  writeLocal(context, LOCAL_FILES.kbBinding, kbBinding.text);
  writeLocal(context, LOCAL_FILES.state, serializeState(nextState));
  writeFile(excludePath, excludes.text);

  return {
    ok: true,
    kb,
    denyRules: { count: nextState.denyRules.length, added: settings.deny.added, removed: settings.deny.removed },
    allowWrite: nextState.allowWrite,
    excludes: { added: excludes.added, removed: excludes.removed },
    written: Object.values(LOCAL_FILES),
  };
}

function runCodeassemblySync(cloneDir: string): SyncRun {
  const result = spawnSync('codeassembly', ['sync', '--harness', 'claude'], { cwd: cloneDir, encoding: 'utf8' });
  const missing = isEnoent(result.error);
  if (result.error !== undefined && !missing) {
    throw result.error;
  }
  return { status: result.status, stderr: result.stderr, missing };
}

/** Runs `codeassembly sync` in the clone and excludes the paths that it creates. */
function runSync(context: Context, run: (cloneDir: string) => SyncRun): PrepareResult {
  const stateOutcome = readState(context);
  if (!stateOutcome.ok) {
    return stateOutcome;
  }
  if (!existsSync(path.join(context.cloneDir, LOCAL_FILES.state))) {
    return {
      ok: false,
      error: 'not-applied',
      message: 'run apply before sync, so that the clone declares its sources',
    };
  }
  const before = new Set(context.git.listUntracked(context.cloneDir));
  const result = run(context.cloneDir);
  if (result.missing) {
    return { ok: false, error: 'codeassembly-missing', message: 'the codeassembly command is not on PATH' };
  }
  if (result.status !== 0) {
    return { ok: false, error: 'sync-failed', message: result.stderr.trim().split('\n').slice(-5).join('\n') };
  }
  const changed = context.git.listChangedTracked(context.cloneDir);
  if (changed.length > 0) {
    return {
      ok: false,
      error: 'tracked-file-changed',
      message: 'codeassembly sync changed files that the client tracks; they are left as the sync wrote them',
      details: { changed },
    };
  }
  const created = context.git
    .listUntracked(context.cloneDir)
    .filter((entry) => !before.has(entry))
    .map((entry) => `/${entry}`);
  const state = stateOutcome.state;
  const desired = [...new Set([...state.syncExcludes, ...created])];
  const excludePath = context.git.findGitPath(context.cloneDir, 'info/exclude');
  const excludes = mergeExcludes({
    text: existsSync(excludePath) ? readFileSync(excludePath, 'utf8') : undefined,
    owned: state.syncExcludes,
    desired,
  });
  writeFile(excludePath, excludes.text);
  writeLocal(context, LOCAL_FILES.state, serializeState({ ...state, syncExcludes: excludes.owned }));
  return { ok: true, excluded: excludes.added };
}

/** Reports whether the tree is clean and whether every entry that the state file records is still in place. */
function runVerify(context: Context): PrepareResult {
  const stateOutcome = readState(context);
  if (!stateOutcome.ok) {
    return stateOutcome;
  }
  const state = stateOutcome.state;
  const status = context.git.listStatus(context.cloneDir);
  const settings = mergeSettings({
    text: readLocal(context, LOCAL_FILES.settings),
    owned: state,
    denyRules: state.denyRules,
    allowWrite: state.allowWrite,
  });
  const excludePath = context.git.findGitPath(context.cloneDir, 'info/exclude');
  const excludeLines = new Set(existsSync(excludePath) ? readFileSync(excludePath, 'utf8').split('\n') : []);
  return {
    ok: true,
    clean: status.length === 0,
    status,
    prepared: existsSync(path.join(context.cloneDir, LOCAL_FILES.state)),
    missing: {
      denyRules: settings.ok ? settings.deny.added : state.denyRules,
      allowWrite: settings.ok ? settings.allowWrite.added : state.allowWrite,
      excludes: [...state.excludes, ...state.syncExcludes].filter((line) => !excludeLines.has(line)),
    },
  };
}

function isSubcommand(value: string | undefined): value is Subcommand {
  return SUBCOMMANDS.some((name) => name === value);
}

function writeFile(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function writeLocal(context: Context, file: string, text: string): void {
  writeFile(path.join(context.cloneDir, file), text);
}

// endregion | Helpers

/** The clone that a subcommand acts on, the files that the skill writes there, and the reads and writes of them. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { CloneGit } from './clone-git.ts';
import { buildInventory, type Inventory } from './inventory.ts';
import { type OwnedState, parseState } from './merge-local-files.ts';

/** The clone and the machine paths that every subcommand reads. */
export interface CloneContext {
  git: CloneGit;
  cloneDir: string;
  cwd: string;
  home: string;
  pathDirs: readonly string[];
}

/** A structured failure, printed as the helper's result. */
export interface PrepareFailure {
  ok: false;
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Any result that the helper prints. */
export type PrepareResult = PrepareFailure | ({ ok: true } & Record<string, unknown>);

/** The files that `apply` writes into the clone, relative to its root. */
export const LOCAL_FILES = {
  codeassemblyLocal: '.agents/codeassembly.local.yaml',
  kbBinding: '.agents/kb.yaml',
  settings: '.claude/settings.local.json',
  state: '.agents/prepare-client-clone.json',
} as const;

/** Returns whether an earlier run wrote the state file. */
export function isPrepared(context: CloneContext): boolean {
  return existsSync(path.join(context.cloneDir, LOCAL_FILES.state));
}

/** Returns the path of the clone's `info/exclude` and its text, undefined when the file is absent. */
export function readExclude(context: CloneContext): { path: string; text: string | undefined } {
  const file = context.git.findGitPath(context.cloneDir, 'info/exclude');
  return { path: file, text: existsSync(file) ? readFileSync(file, 'utf8') : undefined };
}

/** Builds the clone's inventory from git's listing of its files. */
export function readInventory(context: CloneContext): Inventory {
  return buildInventory({
    cloneDir: context.cloneDir,
    files: context.git.listFiles(context.cloneDir),
    ignoredFiles: context.git.listIgnoredFiles(context.cloneDir),
    gitHooksDir: context.git.findGitPath(context.cloneDir, 'hooks'),
    home: context.home,
    pathDirs: context.pathDirs,
  });
}

/** Returns a local file's text, or undefined when it is absent. */
export function readLocal(context: CloneContext, file: string): string | undefined {
  const absolute = path.join(context.cloneDir, file);
  return existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined;
}

/** Reads the state file that records what the skill owns. */
export function readState(context: CloneContext): PrepareFailure | { ok: true; state: OwnedState } {
  return parseState(readLocal(context, LOCAL_FILES.state));
}

/** Writes a file, creating its directory. */
export function writeFile(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Writes a local file of the clone, creating its directory. */
export function writeLocal(context: CloneContext, file: string, text: string): void {
  writeFile(path.join(context.cloneDir, file), text);
}

/**
 * Creates a run directory and finds a ticket's newest run, in the ticket directory or, through a pointer, in an
 * engagement's knowledge base.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { z } from 'zod';

import { isErrorCode } from '../lib/type-guards.ts';
import { CommandError } from './command-error.ts';
import { requireBrief } from './resolve-brief.ts';
import { readRunRecord, RUN_RECORD_FILE } from './run-record.ts';
import { BRIEF_VERSION } from './schemas.ts';

/** The directories that a new run directory contains. */
export const RUN_SUBDIRECTORIES = ['batches', 'lenses', 'map'] as const;

/** The ticket directory's subdirectory that holds its runs and its run pointers. */
export const TICKET_SECURITY_DIR = 'security';

/** A pointer file's contents, which locate a run kept in an engagement's knowledge base. */
export const RunPointerSchema = z.object({
  kb: z.string().min(1),
  kbPath: z.string().min(1),
  runDir: z.string().min(1),
});

export type RunPointer = z.infer<typeof RunPointerSchema>;

/** The filesystem calls that create a run directory, injected so that a test can refuse one. */
export interface RunFiles {
  mkdir(dir: string): void;
  writeFile(file: string, text: string): void;
  rm(file: string): void;
}

export const realRunFiles: RunFiles = {
  mkdir: (dir) => mkdirSync(dir, { recursive: true }),
  writeFile: (file, text) => writeFileSync(file, text, { flag: 'wx' }),
  rm: (file) => rmSync(file, { force: true }),
};

export interface InitRunInput {
  runDir: string;
  /** The absolute path of the brief, which the run record records. */
  brief: string;
  /** The ticket directory in which to write a pointer; requires `kb` and `kbPath`. */
  ticketDir?: string;
  kb?: string;
  kbPath?: string;
}

export interface InitRunResult {
  runDir: string;
  brief: string;
  pointer: string | null;
}

export type LocateRunResult =
  | { found: false }
  | {
      found: true;
      runId: string;
      runDir: string;
      via: 'local' | 'named' | 'pointer';
      kb: string | null;
      exists: boolean;
      /** Whether the run record contains a report; null when the run directory does not exist. */
      finished: boolean | null;
      /** Whether the probe could write to the run directory; present only when a probe ran. */
      writable?: boolean;
      /** The path that a sandbox write grant names for this run; present only when a probe ran. */
      grant?: string;
    };

/**
 * Creates the run directory with its subdirectories and its run record, which records the brief, and, for a run in a
 * knowledge base, the ticket's pointer to it. A refused write is `run-dir-not-writable`, with the path that a sandbox
 * grant names.
 */
export function initRun(input: InitRunInput, files: RunFiles): InitRunResult {
  const target = resolvePointer(input);
  if (existsSync(input.runDir)) {
    throw new CommandError('invalid-args', `the run directory ${input.runDir} already exists`);
  }
  if (target !== undefined && existsSync(target.file)) {
    throw new CommandError('invalid-args', `the pointer ${target.file} already exists`);
  }
  const brief = requireBrief(input.brief);
  const record = { briefVersion: BRIEF_VERSION, brief, stages: {} };
  try {
    for (const name of RUN_SUBDIRECTORIES) files.mkdir(path.join(input.runDir, name));
    files.writeFile(path.join(input.runDir, RUN_RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    const grant = input.kbPath ?? findExistingAncestor(input.runDir);
    throw new CommandError('run-dir-not-writable', `cannot create ${input.runDir}: ${describeError(error)}`, {
      runDir: input.runDir,
      grant,
    });
  }
  if (target === undefined) return { runDir: input.runDir, brief, pointer: null };
  files.mkdir(path.dirname(target.file));
  files.writeFile(target.file, `${JSON.stringify(target.pointer, null, 2)}\n`);
  return { runDir: input.runDir, brief, pointer: target.file };
}

/**
 * Finds a run, the newest of a ticket directory by run ID among its run directories and its pointers or a named run
 * directory, and reports whether it exists and has finished. With `probeWrite`, it also reports whether the run
 * directory accepts a write.
 */
export function locateRun(
  source: { ticketDir: string } | { runDir: string },
  options: { probeWrite: boolean },
  files: RunFiles,
): LocateRunResult {
  if ('runDir' in source) {
    const location: RunLocation = { runDir: source.runDir, via: 'named', kb: null, grant: source.runDir };
    return describeRun(path.basename(source.runDir), location, options, files);
  }
  const securityDir = path.join(source.ticketDir, TICKET_SECURITY_DIR);
  const entry = findNewestEntry(securityDir);
  if (entry === undefined) return { found: false };
  const entryPath = path.join(securityDir, entry.name);
  const location: RunLocation =
    entry.kind === 'directory'
      ? { runDir: entryPath, via: 'local', kb: null, grant: entryPath }
      : readPointerLocation(entryPath);
  return describeRun(entry.runId, location, options, files);
}

// region | Helpers

/** Where a run is, how it was found, and the path that a sandbox write grant names for it. */
interface RunLocation {
  runDir: string;
  via: 'local' | 'named' | 'pointer';
  kb: string | null;
  grant: string;
}

/** One run entry of a ticket's `security/` directory. */
interface RunEntry {
  name: string;
  runId: string;
  kind: 'directory' | 'pointer';
}

/** Reports whether a located run exists and has finished, and, with `probeWrite`, whether it accepts a write. */
function describeRun(
  runId: string,
  location: RunLocation,
  options: { probeWrite: boolean },
  files: RunFiles,
): LocateRunResult {
  const exists = existsSync(location.runDir);
  const finished = exists ? readRunRecord(location.runDir).report !== undefined : null;
  const result: LocateRunResult = {
    found: true,
    runId,
    runDir: location.runDir,
    via: location.via,
    kb: location.kb,
    exists,
    finished,
  };
  if (!options.probeWrite || !exists) return result;
  return { ...result, writable: probeWrite(location.runDir, files), grant: location.grant };
}

/** Returns the nearest ancestor of `dir`, or `dir` itself, that exists. */
function findExistingAncestor(dir: string): string {
  let current = dir;
  while (!existsSync(current) && path.dirname(current) !== current) current = path.dirname(current);
  return current;
}

/** Returns the newest run entry of `securityDir`, ignoring entries that are neither directories nor pointers. */
function findNewestEntry(securityDir: string): RunEntry | undefined {
  if (!existsSync(securityDir)) return undefined;
  const entries = readdirSync(securityDir, { withFileTypes: true }).flatMap((dirent): RunEntry[] => {
    if (dirent.isDirectory()) return [{ name: dirent.name, runId: dirent.name, kind: 'directory' }];
    if (dirent.isFile() && dirent.name.endsWith('.json')) {
      return [{ name: dirent.name, runId: dirent.name.slice(0, -'.json'.length), kind: 'pointer' }];
    }
    return [];
  });
  return entries.toSorted((a, b) => b.runId.localeCompare(a.runId))[0];
}

/** True when a filesystem error is a refusal of access, which the sandbox reports as `EPERM` or `EACCES`. */
function isRefusal(error: unknown): boolean {
  return isErrorCode(error, 'EPERM') || isErrorCode(error, 'EACCES');
}

/** Creates and removes a probe file in `dir`, and reports whether the write succeeded. */
function probeWrite(dir: string, files: RunFiles): boolean {
  const probe = path.join(dir, `.write-probe-${process.pid}`);
  try {
    files.writeFile(probe, '');
  } catch (error) {
    if (isRefusal(error)) return false;
    throw error;
  }
  files.rm(probe);
  return true;
}

/** Reads a pointer file, refusing one that does not match the pointer's shape. */
function readPointerLocation(file: string): RunLocation {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CommandError('invalid-input', `${file} is not JSON: ${describeError(error)}`, { file });
  }
  const parsed = RunPointerSchema.safeParse(json);
  if (!parsed.success) {
    throw new CommandError('invalid-input', `${file} is not a run pointer`, { file });
  }
  return { runDir: parsed.data.runDir, via: 'pointer', kb: parsed.data.kb, grant: parsed.data.kbPath };
}

/** Returns the pointer that `initRun` writes and its file, or undefined when the input does not ask for one. */
function resolvePointer(input: InitRunInput): { file: string; pointer: RunPointer } | undefined {
  if (input.ticketDir === undefined) return undefined;
  if (input.kb === undefined || input.kbPath === undefined) {
    throw new CommandError('invalid-args', '--ticket-dir requires --kb and --kb-path');
  }
  return {
    file: path.join(input.ticketDir, TICKET_SECURITY_DIR, `${path.basename(input.runDir)}.json`),
    pointer: { kb: input.kb, kbPath: input.kbPath, runDir: input.runDir },
  };
}

// endregion | Helpers

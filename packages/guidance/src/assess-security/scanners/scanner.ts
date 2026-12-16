import path from 'node:path';

import type { ScanResult, ToolStatus } from '../schemas.ts';
import {
  buildInvocation,
  formatCommand,
  type Invocation,
  type Mount,
  type ToolDependencies,
  type ToolOutcome,
  type ToolRoute,
} from '../tools.ts';

/** What a scanner reads: the exported tree, the repository, and the scratch paths of the run. */
export interface ScanContext {
  /** The exported tree. */
  tree: string;
  /** The repository whose commit was exported, which the history scan reads. */
  root: string;
  scope: readonly string[];
  exclude: readonly string[];
  /** The exported files, relative to the tree. */
  files: readonly string[];
  /** A directory that the scanners may write and that the run deletes afterward. */
  scratch: string;
  /** The directory that holds osv-scanner's offline databases. */
  cacheDir: string;
  semgrepConfig: string | undefined;
  dependencies: ScanDependencies;
}

/** The processes that the scanners start. */
export interface ScanDependencies extends ToolDependencies {
  /** Runs `git -C root` with `args` and returns its stdout, throwing on a non-zero exit. */
  git(args: readonly string[], root: string): string;
}

/** A result before the run assigns its ID. */
export type ScanFinding = Omit<ScanResult, 'id'>;

/** What one scanner reports to the baseline. */
export interface ScannerOutcome {
  version: string | null;
  commands: string[];
  status: ToolStatus;
  reason: string | null;
  detail: string | null;
  findings: ScanFinding[];
}

/** A scanner of the baseline. */
export interface Scanner {
  /** Returns the reason that the scanner does not apply to the context, or undefined when it applies. */
  checkApplies(context: ScanContext): string | undefined;
  run(route: ToolRoute, context: ScanContext): ScannerOutcome;
}

/** Runs an invocation and records its command line. */
export function runInvocation(
  invocation: Invocation,
  context: ScanContext,
  commands: string[],
): { outcome: ToolOutcome; command: string } {
  const command = formatCommand(invocation);
  commands.push(command);
  return { outcome: context.dependencies.runTool(invocation, context.scratch), command };
}

/**
 * Reads a scanner's version through its route. Returns the version, or a failed outcome whose reason names the
 * exit code; the scanner's stderr is not kept, because a tool may quote the scanned code in it.
 */
export function readVersion(
  route: ToolRoute,
  args: readonly string[],
  parse: (stdout: string) => string | undefined,
  context: ScanContext,
  commands: string[],
  env: Record<string, string> = {},
): { version: string } | { failed: ScannerOutcome } {
  const { outcome } = runInvocation(buildInvocation(route, args, { env }), context, commands);
  const version = 'exitCode' in outcome && outcome.exitCode === 0 ? parse(outcome.stdout) : undefined;
  if (version !== undefined) return { version };
  return { failed: buildFailure(null, commands, `could not read the version: ${describeOutcome(outcome)}`) };
}

/** Builds the outcome of a scanner that started and failed. */
export function buildFailure(version: string | null, commands: string[], reason: string): ScannerOutcome {
  return { version, commands, status: 'failed', reason, detail: null, findings: [] };
}

/** Describes a run that did not succeed: its spawn error or its exit code. */
export function describeOutcome(outcome: ToolOutcome): string {
  return 'spawnError' in outcome ? `could not start: ${outcome.spawnError}` : `exited with code ${outcome.exitCode}`;
}

/** Returns a path that a scanner reported, relative to `base` and in POSIX form, or unchanged when it is relative. */
export function relativize(reported: string, base: string): string {
  const relative = path.isAbsolute(reported) ? path.relative(base, reported) : reported;
  return relative.split(path.sep).join('/');
}

/** Returns whether a repository-relative path is in the scope: under a scope path and matching no exclusion. */
export function isInScope(file: string, scope: readonly string[], exclude: readonly string[]): boolean {
  const underScope = scope.some((scopePath) => {
    const prefix = scopePath.replace(/\/+$/, '');
    return prefix === '.' || file === prefix || file.startsWith(`${prefix}/`);
  });
  return underScope && exclude.every((glob) => !path.matchesGlob(file, glob));
}

/** Returns the mount list that a containerized scanner needs, with the scratch directory writable. */
export function buildMounts(context: ScanContext, readOnly: readonly string[]): Mount[] {
  return [...readOnly.map((mountPath) => ({ path: mountPath })), { path: context.scratch, writable: true }];
}

/** Parses JSON, returning undefined for text that is not JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Builds a finding with every optional field null. */
export function buildFinding(fields: Pick<ScanFinding, 'rule' | 'tool'> & Partial<ScanFinding>): ScanFinding {
  return {
    file: null,
    startLine: null,
    endLine: null,
    commit: null,
    reference: null,
    severity: null,
    detail: null,
    disposition: 'lead',
    reason: null,
    ...fields,
  };
}

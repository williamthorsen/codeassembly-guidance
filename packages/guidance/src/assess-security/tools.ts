import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

export const SCANNER_NAMES = ['gitleaks', 'hadolint', 'osv-scanner', 'semgrep'] as const;

export type ScannerName = (typeof SCANNER_NAMES)[number];

/** The outcome of one tool run: its exit code and captured output, or the reason that it could not be spawned. */
export type ToolOutcome = { exitCode: number; stdout: string; stderr: string } | { spawnError: string };

/** How a scanner is invoked: a local executable, a container image pinned by digest, or an ephemeral runner. */
export type ToolRoute =
  | { kind: 'local'; command: string; source: 'flag' | 'path' }
  | { kind: 'image'; reference: string; release: string; prefix: readonly string[] }
  | { kind: 'runner'; command: string; prefix: readonly string[]; release: string };

/** A host path that a containerized scanner may read, or write when `writable`. */
export interface Mount {
  path: string;
  writable?: boolean;
}

/** One process to start. */
export interface Invocation {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** How long the process may run before it is stopped; without one, it runs until it exits. */
  timeoutMs?: number;
}

/** The processes that the scanners start, injected so that tests can supply fixtures. */
export interface ToolDependencies {
  /** Returns the absolute path of `command` on `PATH`, or undefined when it is absent. */
  which(command: string): string | undefined;
  runTool(invocation: Invocation, cwd: string): ToolOutcome;
}

/** Where a scanner comes from when it is not installed: an image or a runner, pinned to one release. */
type PinnedSource =
  | { kind: 'image'; image: string; digest: string; release: string; prefix: readonly string[] }
  | { kind: 'runner'; command: string; prefix: readonly string[]; release: string };

/**
 * The pinned fetch routes. Each image digest is the multi-platform index of the release that it names, read with
 * `docker buildx imagetools inspect`.
 */
export const PINNED_SOURCES: Readonly<Record<ScannerName, PinnedSource>> = {
  gitleaks: {
    kind: 'image',
    image: 'ghcr.io/gitleaks/gitleaks',
    digest: 'sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f',
    release: '8.30.1',
    prefix: [],
  },
  hadolint: {
    kind: 'image',
    image: 'hadolint/hadolint',
    digest: 'sha256:e34c5043282e5d76212d5aff8e0cf002fb9348d6ccf19bd487b4a4675a16ff6d',
    release: '2.16.1',
    prefix: ['hadolint'],
  },
  'osv-scanner': {
    kind: 'image',
    image: 'ghcr.io/google/osv-scanner',
    digest: 'sha256:a70ffffc2bfd33482953e5d6b64c6fcdb30239717a07b0f0d3ab2859ce3e4cde',
    release: '2.7.1',
    prefix: [],
  },
  semgrep: { kind: 'runner', command: 'uvx', prefix: ['semgrep==1.189.0'], release: '1.189.0' },
};

/**
 * The repository and commit from which `stage-semgrep-rules` stages the standing ruleset: the default branch's head
 * on 2026-12-17.
 */
export const SEMGREP_RULES_SOURCE = {
  url: 'https://github.com/semgrep/semgrep-rules',
  commit: 'bcee624f7732fd29d7fea9a3256a4aa9d3a9bbe3',
} as const;

/** The adapter that searches `PATH` and starts processes. */
export const realToolDependencies: ToolDependencies = {
  which(command) {
    const directories = (process.env['PATH'] ?? '').split(path.delimiter);
    for (const directory of directories) {
      if (directory === '') continue;
      const candidate = path.join(directory, command);
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        // Try the next directory.
      }
    }
    return;
  },
  runTool(invocation, cwd) {
    const result = spawnSync(invocation.command, invocation.args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, ...invocation.env },
      maxBuffer: 512 * 1024 * 1024,
      ...(invocation.timeoutMs !== undefined && { timeout: invocation.timeoutMs }),
    });
    if (result.error !== undefined) return { spawnError: describeError(result.error) };
    return { exitCode: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  },
};

/**
 * Builds the invocation of a scanner on its route. A container runs without a network unless `network` is set, with
 * each mount at the same path that it has on the host, so that the scanner's arguments do not depend on the route.
 */
export function buildInvocation(
  route: ToolRoute,
  args: readonly string[],
  options: { env?: Record<string, string>; mounts?: readonly Mount[]; network?: boolean } = {},
): Invocation {
  const env = options.env ?? {};
  switch (route.kind) {
    case 'local':
      return { command: route.command, args: [...args], env };
    case 'runner':
      return { command: route.command, args: [...route.prefix, ...args], env };
    case 'image':
      return {
        command: 'docker',
        args: [
          'run',
          '--rm',
          '--network',
          options.network === true ? 'bridge' : 'none',
          ...(options.mounts ?? []).flatMap((mount) => [
            '--volume',
            `${mount.path}:${mount.path}${mount.writable === true ? '' : ':ro'}`,
          ]),
          ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
          route.reference,
          ...route.prefix,
          ...args,
        ],
        env: {},
      };
  }
}

/**
 * Resolves a scanner to its route: a path given by `--tool`, then `PATH`, then, only when `allowFetch` is set, its
 * pinned image or runner. Returns the reason when no route is available.
 */
export function resolveTool(
  name: ScannerName,
  options: { allowFetch: boolean; toolPaths: ReadonlyMap<string, string> },
  dependencies: ToolDependencies,
): { route: ToolRoute } | { reason: string } {
  const given = options.toolPaths.get(name);
  if (given !== undefined) return { route: { kind: 'local', command: given, source: 'flag' } };
  const installed = dependencies.which(name);
  if (installed !== undefined) return { route: { kind: 'local', command: installed, source: 'path' } };
  if (!options.allowFetch) return { reason: `${name} is not installed, and --allow-fetch is not set` };

  const pinned = PINNED_SOURCES[name];
  if (pinned.kind === 'image') {
    if (dependencies.which('docker') === undefined) {
      return { reason: `${name} is not installed, and docker is not available to run its pinned image` };
    }
    return {
      route: {
        kind: 'image',
        reference: `${pinned.image}@${pinned.digest}`,
        release: pinned.release,
        prefix: pinned.prefix,
      },
    };
  }
  if (dependencies.which(pinned.command) === undefined) {
    return { reason: `${name} is not installed, and ${pinned.command} is not available to run it` };
  }
  return { route: { kind: 'runner', command: pinned.command, prefix: pinned.prefix, release: pinned.release } };
}

/** Describes a route for the run record: the executable's path, or what was fetched. */
export function describeRoute(route: ToolRoute): string {
  switch (route.kind) {
    case 'local':
      return route.source === 'flag' ? `${route.command} (--tool)` : route.command;
    case 'image':
      return `image ${route.reference}`;
    case 'runner':
      return `${route.command} ${route.prefix.join(' ')}`;
  }
}

/** Returns the command line of an invocation as one string, for the run record. */
export function formatCommand(invocation: Invocation): string {
  return [invocation.command, ...invocation.args].map(quoteArgument).join(' ');
}

// region | Helpers

/** Quotes an argument for display when it contains characters that a shell would split or expand. */
function quoteArgument(argument: string): string {
  return /^[\w@%+=:,./-]+$/.test(argument) ? argument : `'${argument.replaceAll("'", String.raw`'\''`)}'`;
}

// endregion | Helpers

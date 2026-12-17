import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { readRulesManifest } from './rules-manifest.ts';
import type { ScanDependencies } from './scanners/scanner.ts';
import { describeRoute, resolveTool, SCANNER_NAMES, type ScannerName } from './tools.ts';

/** What `preflight` reads: the repository that the review covers, the user's home, and the standing ruleset. */
export interface PreflightOptions {
  root: string;
  home: string;
  rulesDir: string;
}

/** How a scanner can run on this machine. */
export interface ScannerAvailability {
  name: ScannerName;
  status: 'installed' | 'fetch-only' | 'unavailable';
  route?: string;
  reason?: string;
}

/** What the machine has for a security review, and what it lacks. */
export interface PreflightReport {
  scanners: ScannerAvailability[];
  containerRuntime: { name: 'docker'; installed: boolean; running: boolean; neededBy: ScannerName[] };
  semgrepRuleset: { path: string; exists: boolean; commit?: string; rules?: number; stageWith?: string };
  deletionPaths: Array<{ path: string; purpose: string; exists: boolean }>;
}

/** Reports each scanner's route, the container runtime, the standing semgrep ruleset, and the paths to delete. */
export function runPreflight(options: PreflightOptions, dependencies: ScanDependencies): PreflightReport {
  const scanners: ScannerAvailability[] = [];
  const neededBy: ScannerName[] = [];
  for (const name of SCANNER_NAMES) {
    const local = resolveTool(name, { allowFetch: false, toolPaths: new Map() }, dependencies);
    if ('route' in local) {
      scanners.push({ name, status: 'installed', route: describeRoute(local.route) });
      continue;
    }
    const fetched = resolveTool(name, { allowFetch: true, toolPaths: new Map() }, dependencies);
    if ('route' in fetched) {
      scanners.push({ name, status: 'fetch-only', route: describeRoute(fetched.route) });
      if (fetched.route.kind === 'image') neededBy.push(name);
    } else {
      scanners.push({ name, status: 'unavailable', reason: fetched.reason });
    }
  }

  const installed = dependencies.which('docker') !== undefined;
  return {
    scanners,
    containerRuntime: {
      name: 'docker',
      installed,
      running: installed && checkDockerRunning(options.root, dependencies),
      neededBy,
    },
    semgrepRuleset: describeRuleset(options.rulesDir),
    deletionPaths: listDeletionPaths(options, dependencies),
  };
}

/** Returns the directory in which Claude Code keeps a project's session transcripts and memory. */
export function resolveProjectDir(home: string, projectPath: string): string {
  return path.join(home, '.claude', 'projects', projectPath.replaceAll(/[^A-Za-z0-9]/g, '-'));
}

// region | Helpers

/** Returns true when `docker info` exits 0, which requires a running daemon. */
function checkDockerRunning(root: string, dependencies: ScanDependencies): boolean {
  const outcome = dependencies.runTool({ command: 'docker', args: ['info'], env: {} }, root);
  return 'exitCode' in outcome && outcome.exitCode === 0;
}

/** Describes the standing ruleset from its directory and the manifest that `stage-semgrep-rules` writes. */
function describeRuleset(rulesDir: string): PreflightReport['semgrepRuleset'] {
  const exists = existsSync(rulesDir) && readdirSync(rulesDir).length > 0;
  if (!exists) {
    return { path: rulesDir, exists, stageWith: `assess-security.mjs stage-semgrep-rules --rules-dir ${rulesDir}` };
  }
  const manifest = readRulesManifest(rulesDir);
  return manifest === undefined
    ? { path: rulesDir, exists }
    : { path: rulesDir, exists, commit: manifest.commit, rules: manifest.rules };
}

/** Lists the harness's per-project directories for the root and, from a linked worktree, for the main worktree. */
function listDeletionPaths(
  options: PreflightOptions,
  dependencies: ScanDependencies,
): PreflightReport['deletionPaths'] {
  const projects = [options.root];
  const mainRoot = findMainWorktree(options.root, dependencies);
  if (mainRoot !== undefined && mainRoot !== options.root) projects.push(mainRoot);
  return projects.map((project) => {
    const directory = resolveProjectDir(options.home, project);
    return {
      path: directory,
      purpose: `Claude Code session transcripts and memory for ${project}`,
      exists: existsSync(directory),
    };
  });
}

/** Returns the main worktree of the repository at `root`, or undefined when `root` is not in a repository. */
function findMainWorktree(root: string, dependencies: ScanDependencies): string | undefined {
  let commonDir: string;
  try {
    commonDir = dependencies.git(['rev-parse', '--path-format=absolute', '--git-common-dir'], root).trim();
  } catch {
    return undefined;
  }
  return path.basename(commonDir) === '.git' ? path.dirname(commonDir) : undefined;
}

// endregion | Helpers

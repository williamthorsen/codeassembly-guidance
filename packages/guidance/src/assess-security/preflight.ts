import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from '../lib/type-guards.ts';
import { findMainWorktree } from './main-worktree.ts';
import { type BrowserProbe, resolveBrowser } from './pdf-renderer.ts';
import { readRulesManifest } from './rules-manifest.ts';
import type { ScanDependencies } from './scanners/scanner.ts';
import { describeRoute, resolveTool, SCANNER_NAMES, type ScannerName } from './tools.ts';

/** What `preflight` reads: the repository that the review covers, the user's home, and the standing ruleset. */
export interface PreflightOptions {
  root: string;
  home: string;
  rulesDir: string;
  /** The browser that `--chrome` names, which the search tries first. */
  chrome: string | undefined;
  browser: BrowserProbe;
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
  /** The browser that prints the deliverable's PDF, or why `report` will write the HTML alone. */
  pdfRenderer: { status: 'available'; path: string } | { status: 'unavailable'; reason: string };
}

/**
 * Reports each scanner's route, the container runtime, the standing semgrep ruleset, the paths to delete, and the
 * browser that prints the deliverable.
 */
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
  const browser = resolveBrowser(options.chrome, options.browser, dependencies);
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
    pdfRenderer:
      'path' in browser ? { status: 'available', path: browser.path } : { status: 'unavailable', ...browser },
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

/**
 * Lists what Claude Code keeps for the root and, from a linked worktree, for the main worktree: each project directory,
 * the file snapshots of each of its sessions, the prompt history, and the pasted content that the project's prompts
 * reference.
 */
function listDeletionPaths(
  options: PreflightOptions,
  dependencies: ScanDependencies,
): PreflightReport['deletionPaths'] {
  const projects = [options.root];
  const mainRoot = findMainWorktree(options.root, (args, root) => dependencies.git(args, root));
  if (mainRoot !== undefined && mainRoot !== options.root) projects.push(mainRoot);
  const claudeDir = path.join(options.home, '.claude');
  const entries: PreflightReport['deletionPaths'] = [];
  const sessionIds: string[] = [];
  for (const project of projects) {
    const directory = resolveProjectDir(options.home, project);
    entries.push({
      path: directory,
      purpose: `Claude Code session transcripts and memory for ${project}`,
      exists: existsSync(directory),
    });
    if (existsSync(directory)) {
      for (const name of readdirSync(directory)) {
        if (name.endsWith('.jsonl')) sessionIds.push(name.slice(0, -'.jsonl'.length));
      }
    }
  }
  for (const sessionId of sessionIds) {
    const directory = path.join(claudeDir, 'file-history', sessionId);
    if (existsSync(directory)) {
      entries.push({ path: directory, purpose: `Claude Code file snapshots of session ${sessionId}`, exists: true });
    }
  }
  const historyFile = path.join(claudeDir, 'history.jsonl');
  entries.push({
    path: historyFile,
    purpose: `Claude Code prompt history: delete the lines whose project is ${projects.join(' or ')}`,
    exists: existsSync(historyFile),
  });
  for (const hash of readPastedHashes(historyFile, projects)) {
    const file = path.join(claudeDir, 'paste-cache', `${hash}.txt`);
    entries.push({ path: file, purpose: 'Content pasted into a prompt of the project', exists: existsSync(file) });
  }
  return entries;
}

/** Returns the paste-cache hashes that the history's prompts of `projects` reference, once each. */
function readPastedHashes(historyFile: string, projects: readonly string[]): string[] {
  if (!existsSync(historyFile)) return [];
  const hashes = new Set<string>();
  for (const line of readFileSync(historyFile, 'utf8').split('\n')) {
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(entry) || typeof entry['project'] !== 'string' || !projects.includes(entry['project'])) continue;
    const pastedContents = entry['pastedContents'];
    if (!isRecord(pastedContents)) continue;
    for (const pasted of Object.values(pastedContents)) {
      if (isRecord(pasted) && typeof pasted['contentHash'] === 'string') hashes.add(pasted['contentHash']);
    }
  }
  return [...hashes];
}

// endregion | Helpers

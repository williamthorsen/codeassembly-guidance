import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { readResults } from './dispose.ts';
import { gitleaksScanner } from './scanners/gitleaks.ts';
import { hadolintScanner } from './scanners/hadolint.ts';
import { osvScanner } from './scanners/osv.ts';
import type { ScanContext, ScanDependencies, ScanFinding, Scanner, ScannerOutcome } from './scanners/scanner.ts';
import { semgrepScanner } from './scanners/semgrep.ts';
import type { ExportRecord, ResultsFile, ScanResult, ToolRecord } from './schemas.ts';
import { describeRoute, resolveTool, SCANNER_NAMES, type ScannerName } from './tools.ts';

/** The directory inside the run directory that holds each tool's saved results. */
export const BASELINE_DIR = 'baseline';

/** Options of one baseline run. */
export interface BaselineOptions {
  runDir: string;
  exported: ExportRecord;
  cacheDir: string;
  semgrepConfig: string | undefined;
  allowFetch: boolean;
  toolPaths: ReadonlyMap<string, string>;
}

const SCANNERS: Readonly<Record<ScannerName, Scanner>> = {
  gitleaks: gitleaksScanner,
  hadolint: hadolintScanner,
  'osv-scanner': osvScanner,
  semgrep: semgrepScanner,
};

/** One secret that the secret scan found, by location only. */
export type SecretLocation = Pick<ScanResult, 'commit' | 'detail' | 'disposition' | 'file' | 'id' | 'startLine'>;

/**
 * Lists every result of the secret scan, whatever its disposition, from the results file that its tool record names.
 * Each one is a notification trigger, including a history hit outside the review's scope.
 */
export function listSecrets(runDir: string, tools: readonly ToolRecord[]): SecretLocation[] {
  return tools
    .flatMap((tool) =>
      tool.name !== 'gitleaks' || tool.output === null ? [] : readResults(path.join(runDir, tool.output)).results,
    )
    .map(({ id, file, startLine, commit, detail, disposition }) => ({
      id,
      file,
      startLine,
      commit,
      detail,
      disposition,
    }));
}

/**
 * Runs every scanner over the exported tree, saves each one's results to `baseline/{tool}.json` in the run directory,
 * and returns one run-record row per scanner. A scanner that does not apply, cannot be resolved, or fails is recorded
 * with its reason, and the run continues.
 */
export function runBaseline(options: BaselineOptions, dependencies: ScanDependencies): ToolRecord[] {
  for (const name of options.toolPaths.keys()) {
    if (SCANNER_NAMES.every((scanner) => scanner !== name)) {
      throw new CommandError('invalid-args', `--tool names an unknown scanner: ${name}`);
    }
  }
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'assess-security-'));
  try {
    const context: ScanContext = {
      tree: options.exported.out,
      root: options.exported.root,
      scope: options.exported.scope,
      exclude: options.exported.exclude,
      files: options.exported.files,
      scratch,
      cacheDir: options.cacheDir,
      semgrepConfig: options.semgrepConfig,
      dependencies,
    };
    mkdirSync(path.join(options.runDir, BASELINE_DIR), { recursive: true });
    return SCANNER_NAMES.map((name) => runScanner(name, context, options, dependencies));
  } finally {
    // The scratch directory holds the scanners' raw reports, which can contain personal data.
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Writes one tool's results with sequential IDs, `{tool}-01` onward, and returns the path relative to the run dir. */
export function saveResults(runDir: string, tool: string, findings: readonly ScanFinding[]): string {
  const results: ScanResult[] = findings.map((finding, index) => ({
    id: `${tool}-${String(index + 1).padStart(2, '0')}`,
    ...finding,
  }));
  const document: ResultsFile = { tool, results };
  const relative = `${BASELINE_DIR}/${tool}.json`;
  mkdirSync(path.join(runDir, BASELINE_DIR), { recursive: true });
  writeFileSync(path.join(runDir, relative), `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  return relative;
}

// region | Helpers

/** Builds the run-record row of a scanner from its outcome. */
function buildRecord(
  name: string,
  route: string | null,
  outcome: Pick<ScannerOutcome, 'commands' | 'detail' | 'reason' | 'status' | 'version'>,
  results: number,
  output: string | null,
): ToolRecord {
  return {
    name,
    version: outcome.version,
    route,
    commands: outcome.commands,
    status: outcome.status,
    reason: outcome.reason,
    detail: outcome.detail,
    counts: { results },
    output,
  };
}

/** Runs one scanner and saves its results, or records why it did not run. */
function runScanner(
  name: ScannerName,
  context: ScanContext,
  options: BaselineOptions,
  dependencies: ScanDependencies,
): ToolRecord {
  const scanner = SCANNERS[name];
  const notApplicable = scanner.checkApplies(context);
  if (notApplicable !== undefined) {
    return buildRecord(name, null, notRun(notApplicable), 0, null);
  }
  const resolved = resolveTool(name, { allowFetch: options.allowFetch, toolPaths: options.toolPaths }, dependencies);
  if ('reason' in resolved) return buildRecord(name, null, notRun(resolved.reason), 0, null);

  const route = describeRoute(resolved.route);
  const outcome = scanner.run(resolved.route, context);
  if (outcome.status !== 'ran') return buildRecord(name, route, outcome, 0, null);
  const output = saveResults(options.runDir, name, outcome.findings);
  return buildRecord(name, route, outcome, outcome.findings.length, output);
}

/** Builds the outcome of a scanner that did not run. */
function notRun(reason: string): Omit<ScannerOutcome, 'findings'> {
  return { version: null, commands: [], status: 'not-run', reason, detail: null };
}

// endregion | Helpers

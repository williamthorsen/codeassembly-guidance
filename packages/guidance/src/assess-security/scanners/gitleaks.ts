import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { z } from 'zod';

import { buildInvocation, type ToolRoute } from '../tools.ts';
import {
  buildFailure,
  buildFinding,
  buildMounts,
  describeOutcome,
  isInScope,
  parseJson,
  readVersion,
  relativize,
  runInvocation,
  type ScanContext,
  type ScanFinding,
  type Scanner,
} from './scanner.ts';

/**
 * The fields kept from a gitleaks finding. Every other field is dropped by the parse, among them `Secret`, `Match`,
 * `Line`, and the commit's `Author`, `Email`, and `Message`, which hold the value or personal data.
 */
const GitleaksFindingSchema = z.object({
  RuleID: z.string().min(1),
  File: z.string(),
  StartLine: z.number().int(),
  EndLine: z.number().int(),
  Commit: z.string(),
  Fingerprint: z.string(),
});

const GitleaksReportSchema = z.array(GitleaksFindingSchema);

/**
 * Keeps the user's global and system git config away from the history scan on a host route. gitleaks parses the
 * output of its own `git log -p`, which a global `format.pretty` reformats so that every hit loses its commit. The
 * image route does not take it, because the image's global config supplies the `safe.directory` that a mounted
 * repository needs.
 */
const HERMETIC_GIT_ENV: Readonly<Record<string, string>> = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

/** The secret scan: gitleaks over the exported tree and over the repository's history, with `--redact`. */
export const gitleaksScanner: Scanner = {
  checkApplies: () => {},
  run(route, context) {
    const commands: string[] = [];
    const versionRead = readVersion(route, ['version'], parseVersion, context, commands);
    if ('failed' in versionRead) return versionRead.failed;
    const { version } = versionRead;

    const findings: ScanFinding[] = [];
    for (const scan of ['tree', 'history'] as const) {
      const scanned = runScan(route, scan, context, commands);
      if ('failure' in scanned) return buildFailure(version, commands, `${scan} scan ${scanned.failure}`);
      findings.push(...projectGitleaks(scanned.report, scan, context));
    }
    return { version, commands, status: 'ran', reason: null, detail: null, findings };
  },
};

/**
 * Projects a gitleaks report into findings. A tree finding's path, in its location and its reference, is made
 * relative to the tree; a history finding outside the scope is marked out of scope, and one whose commit gitleaks left
 * empty keeps a null commit with the reason.
 */
export function projectGitleaks(report: unknown, scan: 'history' | 'tree', context: ScanContext): ScanFinding[] {
  const parsed = GitleaksReportSchema.parse(report);
  return parsed.map((hit) => {
    const file = scan === 'tree' ? relativize(hit.File, context.tree) : hit.File;
    const base = buildFinding({
      tool: 'gitleaks',
      rule: hit.RuleID,
      file,
      startLine: hit.StartLine > 0 ? hit.StartLine : null,
      endLine: hit.EndLine > 0 ? hit.EndLine : null,
      reference: hit.Fingerprint === '' ? null : hit.Fingerprint.replace(hit.File, () => file),
    });
    if (scan === 'tree') return { ...base, detail: 'tree' };

    const outOfScope = !isInScope(file, context.scope, context.exclude);
    return {
      ...base,
      commit: hit.Commit === '' ? null : hit.Commit,
      detail: hit.Commit === '' ? 'history; gitleaks reported no commit' : 'history',
      disposition: outOfScope ? 'out-of-scope' : 'lead',
      reason: outOfScope ? 'history hit outside the review scope' : null,
    };
  });
}

// region | Helpers

/**
 * Returns the paths that git needs to read the repository's history: the root, and the common git directory when it
 * lies outside the root, as it does for a linked worktree or a submodule.
 */
function findGitPaths(context: ScanContext): string[] {
  try {
    const common = context.dependencies
      .git(['rev-parse', '--path-format=absolute', '--git-common-dir'], context.root)
      .trim();
    if (common === '') return [context.root];
    const relative = path.relative(context.root, common);
    const isInside = !relative.startsWith('..') && !path.isAbsolute(relative);
    return isInside ? [context.root] : [context.root, common];
  } catch {
    return [context.root];
  }
}

/** Parses `gitleaks version`, which prints the release with or without a leading `v`. */
function parseVersion(stdout: string): string | undefined {
  return /v?(\d+\.\d+\.\d+)/.exec(stdout)?.[1];
}

/** Runs one gitleaks scan into a report in the scratch directory and returns the parsed report. */
function runScan(
  route: ToolRoute,
  scan: 'history' | 'tree',
  context: ScanContext,
  commands: string[],
): { report: unknown } | { failure: string } {
  const reportPath = path.join(context.scratch, `gitleaks-${scan}.json`);
  const target = scan === 'tree' ? context.tree : context.root;
  const invocation = buildInvocation(
    route,
    [
      scan === 'tree' ? 'dir' : 'git',
      target,
      '--redact',
      '--report-format',
      'json',
      '--report-path',
      reportPath,
      '--exit-code',
      '0',
      '--no-banner',
      '--log-level',
      'error',
    ],
    {
      env: scan === 'history' && route.kind !== 'image' ? HERMETIC_GIT_ENV : {},
      mounts: buildMounts(context, scan === 'history' && route.kind === 'image' ? findGitPaths(context) : [target]),
    },
  );
  const { outcome } = runInvocation(invocation, context, commands);
  if (!('exitCode' in outcome) || outcome.exitCode !== 0) return { failure: describeOutcome(outcome) };
  let text: string;
  try {
    text = readFileSync(reportPath, 'utf8');
  } catch (error) {
    return { failure: `wrote no report: ${describeError(error)}` };
  }
  const report = parseJson(text);
  if (!GitleaksReportSchema.safeParse(report).success) return { failure: 'wrote a report in an unexpected shape' };
  return { report };
}

// endregion | Helpers

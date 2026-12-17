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
 * empty takes the commit that introduced its lines.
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

    const commit = hit.Commit === '' ? findIntroducingCommit(hit, context) : { commit: hit.Commit };
    const outOfScope = !isInScope(file, context.scope, context.exclude);
    return {
      ...base,
      commit: commit.commit,
      detail: 'detail' in commit ? `history; ${commit.detail}` : 'history',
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

/** Returns the oldest commit that `git log -L` lists for the hit's lines, or null with the reason that it failed. */
function findIntroducingCommit(
  hit: z.infer<typeof GitleaksFindingSchema>,
  context: ScanContext,
): { commit: string } | { commit: null; detail: string } {
  try {
    const end = Math.max(hit.EndLine, hit.StartLine);
    const log = context.dependencies.git(
      ['log', '--format=%H', '--no-patch', `-L${hit.StartLine},${end}:${hit.File}`],
      context.root,
    );
    const oldest = log.trim().split('\n').at(-1);
    if (oldest !== undefined && /^[0-9a-f]{40,64}$/.test(oldest)) return { commit: oldest };
    return { commit: null, detail: 'commit not found: git log listed none' };
  } catch (error) {
    return { commit: null, detail: `commit not found: ${describeError(error).split('\n', 1)[0] ?? ''}` };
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
    { mounts: buildMounts(context, scan === 'history' && route.kind === 'image' ? findGitPaths(context) : [target]) },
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

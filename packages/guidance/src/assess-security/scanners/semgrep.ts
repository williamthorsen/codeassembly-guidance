import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { buildInvocation } from '../tools.ts';
import {
  buildFailure,
  buildFinding,
  buildMounts,
  describeOutcome,
  parseJson,
  readVersion,
  relativize,
  runInvocation,
  type ScanContext,
  type ScanFinding,
  type Scanner,
} from './scanner.ts';

/**
 * The fields kept from a semgrep result. The parse drops `extra.lines`, the metavariables, the message, and the fix,
 * any of which can contain the matched text.
 */
const SemgrepReportSchema = z.object({
  results: z.array(
    z.object({
      check_id: z.string().min(1),
      path: z.string(),
      start: z.object({ line: z.number().int() }),
      end: z.object({ line: z.number().int() }),
      extra: z.object({ severity: z.string().optional() }),
    }),
  ),
  errors: z.array(z.unknown()),
});

/** Static analysis: semgrep over the tree with a ruleset stored locally, metrics and the version check off. */
export const semgrepScanner: Scanner = {
  checkApplies(context) {
    return context.semgrepConfig === undefined ? 'no local ruleset was given with --semgrep-config' : undefined;
  },
  run(route, context) {
    const commands: string[] = [];
    const env = buildEnvironment(context);
    const versionRead = readVersion(route, ['--version'], parseVersion, context, commands, env);
    if ('failed' in versionRead) return versionRead.failed;
    const { version } = versionRead;
    const config = context.semgrepConfig ?? '';

    const invocation = buildInvocation(
      route,
      ['scan', '--config', config, '--json', '--metrics', 'off', '--disable-version-check', '--quiet', context.tree],
      { env, mounts: buildMounts(context, [context.tree, config]) },
    );
    const { outcome } = runInvocation(invocation, context, commands);
    if (!('exitCode' in outcome) || outcome.exitCode !== 0) {
      return buildFailure(version, commands, `scan ${describeOutcome(outcome)}`);
    }
    const report = parseJson(outcome.stdout);
    const parsed = SemgrepReportSchema.safeParse(report);
    if (!parsed.success) return buildFailure(version, commands, 'scan printed a report in an unexpected shape');
    const errors = parsed.data.errors.length;
    return {
      version,
      commands,
      status: 'ran',
      reason: null,
      detail: errors === 0 ? null : `semgrep reported ${errors} error${errors === 1 ? '' : 's'}`,
      findings: projectSemgrep(report, context),
    };
  },
};

/** Projects a semgrep report into findings. */
export function projectSemgrep(report: unknown, context: ScanContext): ScanFinding[] {
  return SemgrepReportSchema.parse(report).results.map((result) =>
    buildFinding({
      tool: 'semgrep',
      rule: stripConfigPrefix(result.check_id, context.semgrepConfig),
      file: relativize(result.path, context.tree),
      startLine: result.start.line > 0 ? result.start.line : null,
      endLine: result.end.line > 0 ? result.end.line : null,
      severity: result.extra.severity ?? null,
    }),
  );
}

// region | Helpers

/**
 * Returns the environment that keeps semgrep local: its settings in the scratch directory rather than the user's
 * configuration, and the version check and metrics off.
 */
function buildEnvironment(context: ScanContext): Record<string, string> {
  const configHome = path.join(context.scratch, 'semgrep-config');
  mkdirSync(configHome, { recursive: true });
  return { XDG_CONFIG_HOME: configHome, SEMGREP_ENABLE_VERSION_CHECK: '0', SEMGREP_SEND_METRICS: 'off' };
}

/**
 * Removes the prefix that semgrep gives the ID of a rule loaded from a local path: the dotted path of the configured
 * directory, or of a configured file's directory, which would otherwise put the machine's paths into every result.
 */
function stripConfigPrefix(checkId: string, config: string | undefined): string {
  if (config === undefined) return checkId;
  for (const base of [config, path.dirname(config)]) {
    const prefix = `${base.split(path.sep).filter(Boolean).join('.')}.`;
    if (checkId.startsWith(prefix)) return checkId.slice(prefix.length);
  }
  return checkId;
}

/** Parses `semgrep --version`, which prints the release alone. */
function parseVersion(stdout: string): string | undefined {
  return /(\d+\.\d+\.\d+)/.exec(stdout)?.[1];
}

// endregion | Helpers

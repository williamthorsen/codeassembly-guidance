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

/** The fields kept from a hadolint result. The message is dropped, because a shellcheck message quotes the code. */
const HadolintReportSchema = z.array(
  z.object({ code: z.string().min(1), file: z.string(), line: z.number().int(), level: z.string() }),
);

/** The container-file lint: hadolint over each Dockerfile in the scope. */
export const hadolintScanner: Scanner = {
  checkApplies(context) {
    return findDockerfiles(context.files).length === 0 ? 'no Dockerfile in scope' : undefined;
  },
  run(route, context) {
    const commands: string[] = [];
    const versionRead = readVersion(route, ['--version'], parseVersion, context, commands);
    if ('failed' in versionRead) return versionRead.failed;
    const { version } = versionRead;

    const findings: ScanFinding[] = [];
    for (const file of findDockerfiles(context.files)) {
      const invocation = buildInvocation(route, ['--format', 'json', '--no-fail', path.join(context.tree, file)], {
        mounts: buildMounts(context, [context.tree]),
      });
      const { outcome } = runInvocation(invocation, context, commands);
      if (!('exitCode' in outcome) || outcome.exitCode !== 0) {
        return buildFailure(version, commands, `lint of ${file} ${describeOutcome(outcome)}`);
      }
      const report = parseJson(outcome.stdout);
      if (!HadolintReportSchema.safeParse(report).success) {
        return buildFailure(version, commands, `lint of ${file} printed a report in an unexpected shape`);
      }
      findings.push(...projectHadolint(report, context));
    }
    return { version, commands, status: 'ran', reason: null, detail: null, findings };
  },
};

/** Projects a hadolint report into findings. */
export function projectHadolint(report: unknown, context: ScanContext): ScanFinding[] {
  return HadolintReportSchema.parse(report).map((result) =>
    buildFinding({
      tool: 'hadolint',
      rule: result.code,
      file: relativize(result.file, context.tree),
      startLine: result.line > 0 ? result.line : null,
      endLine: result.line > 0 ? result.line : null,
      severity: result.level,
    }),
  );
}

// region | Helpers

/** Returns the exported files that are Dockerfiles: `Dockerfile`, `Dockerfile.*`, and `*.Dockerfile`. */
function findDockerfiles(files: readonly string[]): string[] {
  return files.filter((file) => {
    const name = path.posix.basename(file).toLowerCase();
    return name === 'dockerfile' || name.startsWith('dockerfile.') || name.endsWith('.dockerfile');
  });
}

/** Parses `hadolint --version`, which ends with the release, such as `Haskell Dockerfile Linter 2.16.1`. */
function parseVersion(stdout: string): string | undefined {
  return /(\d+\.\d+\.\d+)/.exec(stdout)?.[1];
}

// endregion | Helpers

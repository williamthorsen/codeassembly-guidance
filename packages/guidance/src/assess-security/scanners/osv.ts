import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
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
 * The lockfile names that osv-scanner 2.7.1 extracts, each with the OSV ecosystem whose offline database it needs. The
 * ecosystem is also the directory name of the database in the bucket and in the cache.
 */
export const LOCKFILE_ECOSYSTEMS: Readonly<Record<string, string>> = {
  'Cargo.lock': 'crates.io',
  'Gemfile.lock': 'RubyGems',
  'Pipfile.lock': 'PyPI',
  'bun.lock': 'npm',
  'composer.lock': 'Packagist',
  'go.mod': 'Go',
  'gradle.lockfile': 'Maven',
  'mix.lock': 'Hex',
  'npm-shrinkwrap.json': 'npm',
  'package-lock.json': 'npm',
  'packages.lock.json': 'NuGet',
  'pdm.lock': 'PyPI',
  'pnpm-lock.yaml': 'npm',
  'poetry.lock': 'PyPI',
  'pom.xml': 'Maven',
  'pubspec.lock': 'Pub',
  'renv.lock': 'CRAN',
  'requirements.txt': 'PyPI',
  'uv.lock': 'PyPI',
  'yarn.lock': 'npm',
};

/** The bucket from which osv-scanner downloads each ecosystem's offline database. */
const DATABASE_BASE_URL = 'https://osv-vulnerabilities.storage.googleapis.com';

/** The fields kept from an osv-scanner report: the lockfile, the package, and each vulnerability group. */
const OsvReportSchema = z.object({
  results: z
    .array(
      z.object({
        source: z.object({ path: z.string() }),
        packages: z
          .array(
            z.object({
              package: z.object({ name: z.string(), version: z.string(), ecosystem: z.string() }),
              groups: z
                .array(z.object({ ids: z.array(z.string()).min(1), max_severity: z.string().optional() }))
                .optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

/**
 * The dependency audit in two steps: The helper downloads each needed ecosystem's offline database, which sends only
 * the ecosystem's name, then osv-scanner scans every lockfile in offline mode, and from its image without a network.
 */
export const osvScanner: Scanner = {
  checkApplies(context) {
    return findLockfiles(context.files).length === 0 ? 'no lockfile in scope' : undefined;
  },
  run(route, context) {
    const commands: string[] = [];
    const versionRead = readVersion(route, ['--version'], parseVersion, context, commands);
    if ('failed' in versionRead) return versionRead.failed;
    const { version } = versionRead;

    const lockfiles = findLockfiles(context.files);
    const ecosystems = [...new Set(lockfiles.map((file) => ecosystemOf(file)))].toSorted();
    const fetched = fetchDatabases(ecosystems, context, commands);
    if ('failure' in fetched) return buildFailure(version, commands, fetched.failure);

    const invocation = buildInvocation(
      route,
      [
        'scan',
        'source',
        '--offline',
        '--format',
        'json',
        ...lockfiles.flatMap((file) => ['--lockfile', path.join(context.tree, file)]),
      ],
      {
        env: { OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: context.cacheDir },
        mounts: buildMounts(context, [context.tree, context.cacheDir]),
      },
    );
    const { outcome } = runInvocation(invocation, context, commands);
    // osv-scanner exits 1 when it finds a vulnerability.
    if (!('exitCode' in outcome) || (outcome.exitCode !== 0 && outcome.exitCode !== 1)) {
      return buildFailure(version, commands, `scan ${describeOutcome(outcome)}`);
    }
    const report = parseJson(outcome.stdout);
    if (!OsvReportSchema.safeParse(report).success) {
      return buildFailure(version, commands, 'scan printed a report in an unexpected shape');
    }
    return {
      version,
      commands,
      status: 'ran',
      reason: null,
      detail: `offline databases: ${fetched.notes.join('; ')}`,
      findings: projectOsv(report, context),
    };
  },
};

/** Projects an osv-scanner report into findings, one per vulnerability group of each package. */
export function projectOsv(report: unknown, context: ScanContext): ScanFinding[] {
  const parsed = OsvReportSchema.parse(report);
  return (parsed.results ?? []).flatMap((result) =>
    (result.packages ?? []).flatMap((entry) =>
      (entry.groups ?? []).map((group) =>
        buildFinding({
          tool: 'osv-scanner',
          rule: group.ids[0] ?? 'unknown',
          file: relativize(result.source.path, context.tree),
          reference: group.ids.join(', '),
          severity: group.max_severity === undefined || group.max_severity === '' ? null : group.max_severity,
          detail: `${entry.package.ecosystem} ${entry.package.name}@${entry.package.version}`,
        }),
      ),
    ),
  );
}

/** Returns the exported files that osv-scanner reads as lockfiles. */
export function findLockfiles(files: readonly string[]): string[] {
  return files.filter((file) => Object.hasOwn(LOCKFILE_ECOSYSTEMS, path.posix.basename(file)));
}

// region | Helpers

/** Returns the ecosystem of a lockfile path. */
function ecosystemOf(file: string): string {
  return LOCKFILE_ECOSYSTEMS[path.posix.basename(file)] ?? 'unknown';
}

/**
 * Downloads each ecosystem's offline database into the cache, keeping one that is already there, and returns a note
 * per ecosystem. A download is renamed into place only once curl succeeds, so an interrupted one is not reused.
 */
function fetchDatabases(
  ecosystems: readonly string[],
  context: ScanContext,
  commands: string[],
): { notes: string[] } | { failure: string } {
  const notes: string[] = [];
  for (const ecosystem of ecosystems) {
    const file = path.join(context.cacheDir, 'osv-scalibr', ecosystem, 'all.zip');
    if (existsSync(file)) {
      notes.push(`${ecosystem} reused from ${statSync(file).mtime.toISOString()}`);
      continue;
    }
    const curl = context.dependencies.which('curl');
    if (curl === undefined) return { failure: 'curl is not available to download the offline database' };
    mkdirSync(path.dirname(file), { recursive: true });
    const partial = `${file}.partial`;
    const { outcome } = runInvocation(
      {
        command: curl,
        args: [
          '--fail',
          '--silent',
          '--show-error',
          '--location',
          '--output',
          partial,
          `${DATABASE_BASE_URL}/${ecosystem}/all.zip`,
        ],
        env: {},
      },
      context,
      commands,
    );
    if (!('exitCode' in outcome) || outcome.exitCode !== 0) {
      rmSync(partial, { force: true });
      return { failure: `downloading the ${ecosystem} database ${describeOutcome(outcome)}` };
    }
    renameSync(partial, file);
    notes.push(`${ecosystem} downloaded`);
  }
  return { notes };
}

/** Parses `osv-scanner --version`, whose first line reads `osv-scanner version: 2.7.1`. */
function parseVersion(stdout: string): string | undefined {
  return /osv-scanner version: (\S+)/.exec(stdout)?.[1];
}

// endregion | Helpers

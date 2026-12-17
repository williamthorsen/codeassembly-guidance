import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { ScanContext, ScanDependencies } from '../scanners/scanner.ts';
import type { Invocation, ToolOutcome } from '../tools.ts';

/** The tree path that the captured fixtures report, after their capture paths were replaced. */
export const FIXTURE_TREE = '/fixture/tree';

/** The repository path that the captured fixtures report. */
export const FIXTURE_ROOT = '/fixture/repo';

/**
 * Values planted in the repository from which the fixtures were captured, or planted in a fixture by a test: the
 * commit author's name and email, a commit message, and each secret. None may appear in any output.
 */
export const PLANTED_VALUES: readonly string[] = [
  'Planted Author',
  'planted.author@example.org',
  'add ops config',
  'x8f3k2Lm9QzR7tY1wE5uI0pA4sD6fG',
  'Zq8Lr2Vx7Np4Kt9Wm3Hs6Jd1',
];

/** Reads a captured scanner report from `__tests__/fixtures/`. */
export function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '__tests__', 'fixtures', name), 'utf8'));
}

/** Returns the captured semgrep report with a planted secret in the fields that a logged-in semgrep fills. */
export function readSemgrepWithLines(): unknown {
  const report = readFixture('semgrep-1.189.0.json');
  const results: unknown = isRecord(report) ? report['results'] : undefined;
  if (!Array.isArray(results)) throw new TypeError('unexpected semgrep fixture');
  for (const result of results) {
    if (!isRecord(result) || !isRecord(result['extra'])) continue;
    result['extra']['lines'] = 'const api_key = "x8f3k2Lm9QzR7tY1wE5uI0pA4sD6fG";';
    result['extra']['metavars'] = { $KEY: { abstract_content: 'x8f3k2Lm9QzR7tY1wE5uI0pA4sD6fG' } };
  }
  return report;
}

/** Builds a scan context over the fixture tree whose dependencies the test supplies. */
export function buildScanContext(
  dependencies: Partial<ScanDependencies>,
  overrides: Partial<Omit<ScanContext, 'dependencies'>> = {},
): ScanContext {
  return {
    tree: FIXTURE_TREE,
    root: FIXTURE_ROOT,
    scope: ['app'],
    exclude: [],
    files: ['app/Dockerfile', 'app/config.js', 'app/package-lock.json', 'app/run.js'],
    scratch: '/scratch',
    cacheDir: '/cache',
    semgrepConfig: undefined,
    dependencies: {
      git: () => {
        throw new Error('git must not run');
      },
      which: () => {},
      runTool: (invocation: Invocation): ToolOutcome => ({ spawnError: `${invocation.command} must not run` }),
      ...dependencies,
    },
    ...overrides,
  };
}

// region | Helpers

/** Returns whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// endregion | Helpers

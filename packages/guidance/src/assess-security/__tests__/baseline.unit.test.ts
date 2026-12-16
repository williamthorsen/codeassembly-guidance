import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import type { ScanDependencies } from '../scanners/scanner.ts';
import { ResultsFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  FIXTURE_ROOT,
  FIXTURE_TREE,
  PLANTED_VALUES,
  readFixture,
  readSemgrepWithLines,
} from '../test-utils/scanner-fixtures.ts';
import type { Invocation, ToolOutcome } from '../tools.ts';

describe('baseline', () => {
  it('runs each installed scanner and saves projected results beside the run record', () => {
    const { runDir, cacheDir, config } = prepareRun();
    const calls: Invocation[] = [];

    const result = runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir, '--semgrep-config', config],
      buildContext('/nowhere', {
        scan: buildFixtureTools(['curl', 'gitleaks', 'hadolint', 'osv-scanner', 'semgrep'], calls),
      }),
    );

    expect(result).toEqual({
      ok: true,
      tools: [
        { name: 'gitleaks', status: 'ran', reason: null, results: 3 },
        { name: 'hadolint', status: 'ran', reason: null, results: 4 },
        { name: 'osv-scanner', status: 'ran', reason: null, results: 4 },
        { name: 'semgrep', status: 'ran', reason: null, results: 2 },
      ],
    });
    const gitleaks = ResultsFileSchema.parse(readJson(path.join(runDir, 'baseline', 'gitleaks.json')));
    expect(gitleaks.results.map(({ id, disposition }) => `${id}:${disposition}`)).toEqual([
      'gitleaks-01:lead',
      'gitleaks-02:out-of-scope',
      'gitleaks-03:lead',
    ]);
    const tools = readRunRecord(runDir).baseline?.tools ?? [];
    expect(tools.map(({ name, version, output }) => ({ name, version, output }))).toEqual([
      { name: 'gitleaks', version: '8.30.1', output: 'baseline/gitleaks.json' },
      { name: 'hadolint', version: '2.16.1', output: 'baseline/hadolint.json' },
      { name: 'osv-scanner', version: '2.7.1', output: 'baseline/osv-scanner.json' },
      { name: 'semgrep', version: '1.189.0', output: 'baseline/semgrep.json' },
    ]);
    expect(tools.find((tool) => tool.name === 'osv-scanner')?.detail).toBe('offline databases: npm downloaded');
  });

  it('downloads the offline database apart from the scan, which runs in offline mode', () => {
    const { runDir, cacheDir } = prepareRun();
    const calls: Invocation[] = [];

    runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir],
      buildContext('/nowhere', { scan: buildFixtureTools(['curl', 'osv-scanner'], calls) }),
    );

    const download = calls.find((call) => call.command === '/bin/curl');
    expect(download?.args.at(-1)).toBe('https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip');
    expect(download?.args.join(' ')).not.toContain('package-lock');
    const scan = calls.find((call) => call.args.includes('scan'));
    expect(scan?.args).toEqual(expect.arrayContaining(['--offline']));
    expect(scan?.env).toEqual({ OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: cacheDir });
  });

  it('runs a fetched scanner image without a network', () => {
    const { runDir, cacheDir } = prepareRun();
    const calls: Invocation[] = [];

    runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir, '--allow-fetch'],
      buildContext('/nowhere', { scan: buildFixtureTools(['curl', 'docker'], calls) }),
    );

    const containerRuns = calls.filter((call) => call.command === 'docker');
    expect(containerRuns.length).toBeGreaterThan(0);
    for (const call of containerRuns) expect(call.args.slice(0, 4)).toEqual(['run', '--rm', '--network', 'none']);
  });

  it('records each missing scanner as not run, with its reason, and fetches nothing', () => {
    const { runDir, cacheDir } = prepareRun();
    const calls: Invocation[] = [];

    const result = runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir],
      buildContext('/nowhere', { scan: buildFixtureTools(['docker', 'uvx', 'curl'], calls) }),
    );

    expect(result).toMatchObject({
      tools: [
        { name: 'gitleaks', status: 'not-run', reason: 'gitleaks is not installed, and --allow-fetch is not set' },
        { name: 'hadolint', status: 'not-run' },
        { name: 'osv-scanner', status: 'not-run' },
        { name: 'semgrep', status: 'not-run', reason: 'no local ruleset was given with --semgrep-config' },
      ],
    });
    expect(calls).toEqual([]);
  });

  it('records a scanner that fails without keeping its stderr', () => {
    const { runDir, cacheDir } = prepareRun();
    const failing: ScanDependencies = {
      ...buildFixtureTools(['gitleaks'], []),
      runTool: (invocation) =>
        invocation.args[0] === 'version'
          ? { exitCode: 0, stdout: 'v8.30.1\n', stderr: '' }
          : { exitCode: 2, stdout: '', stderr: 'x8f3k2Lm9QzR7tY1wE5uI0pA4sD6fG' },
    };

    runCli(['baseline', '--run-dir', runDir, '--cache-dir', cacheDir], buildContext('/nowhere', { scan: failing }));

    const record = readRunRecord(runDir).baseline?.tools.find((tool) => tool.name === 'gitleaks');
    expect(record).toMatchObject({ status: 'failed', reason: 'tree scan exited with code 2', results: 0 });
    expect(JSON.stringify(record)).not.toContain('x8f3k2Lm9QzR7tY1wE5uI0pA4sD6fG');
  });

  it('writes no planted value to any output or saved file', () => {
    const { runDir, cacheDir, config } = prepareRun();

    const result = runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir, '--semgrep-config', config],
      buildContext('/nowhere', {
        scan: buildFixtureTools(['curl', 'gitleaks', 'hadolint', 'osv-scanner', 'semgrep'], []),
      }),
    );

    const written = [JSON.stringify(result), ...readAllFiles(runDir)].join('\n');
    for (const value of PLANTED_VALUES) expect(written).not.toContain(value);
  });

  it.each([
    ['a run record without an export', 'missing-export', (runDir: string) => runDir],
    ['an unknown scanner in --tool', 'invalid-args', withExport],
    ['a second baseline', 'invalid-args', withBaseline],
  ])('refuses %s', (label, error, prepare) => {
    const runDir = prepare(makeScratchDir('security-baseline-'));
    const extra = label.includes('--tool') ? ['--tool', 'trivy=/bin/trivy'] : [];

    expect(runCli(['baseline', '--run-dir', runDir, ...extra], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error,
    });
  });
});

// region | Helpers

/**
 * Builds tool dependencies whose `PATH` contains `commands`, under `/bin`, and that answer each scanner invocation from
 * the captured fixtures, writing gitleaks reports where the invocation asks. Every invocation is pushed to `calls`.
 */
function buildFixtureTools(commands: readonly string[], calls: Invocation[]): ScanDependencies {
  return {
    git: () => {
      throw new Error('git must not run');
    },
    which: (command) => (commands.includes(command) ? `/bin/${command}` : undefined),
    runTool(invocation): ToolOutcome {
      calls.push(invocation);
      return answerInvocation(invocation);
    },
  };
}

/** Answers one invocation with the fixture output of the scanner that it names. */
function answerInvocation(invocation: Invocation): ToolOutcome {
  const words = [invocation.command, ...invocation.args].join(' ');
  const success = (stdout: string): ToolOutcome => ({ exitCode: 0, stdout, stderr: '' });
  if (words.includes('curl')) return success('');
  if (words.includes('--version') || /\bversion$/.test(words)) {
    if (words.includes('osv')) return success('osv-scanner version: 2.7.1\nosv-scalibr version: 0.5.3\n');
    if (words.includes('hadolint')) return success('Haskell Dockerfile Linter 2.16.1\n');
    if (words.includes('semgrep')) return success('1.189.0\n');
    return success('v8.30.1\n');
  }
  if (words.includes('gitleaks') || invocation.args.includes('--redact')) {
    const reportPath = invocation.args[invocation.args.indexOf('--report-path') + 1] ?? '';
    const isTree = invocation.args.includes('dir');
    writeFileSync(reportPath, JSON.stringify(readFixture(`gitleaks-8.30.1-${isTree ? 'dir' : 'git'}.json`)));
    return success('');
  }
  if (words.includes('osv') || invocation.args.includes('--offline')) {
    return { exitCode: 1, stdout: JSON.stringify(readFixture('osv-scanner-2.7.1.json')), stderr: '' };
  }
  if (invocation.args.includes('--no-fail')) return success(JSON.stringify(readFixture('hadolint-2.16.1.json')));
  if (invocation.args.includes('--metrics')) return success(JSON.stringify(readSemgrepWithLines()));
  return { spawnError: `unexpected invocation: ${words}` };
}

/** Builds a run directory whose record holds an export of the fixture tree, and a semgrep config file. */
function prepareRun(): { runDir: string; cacheDir: string; config: string } {
  const scratch = makeScratchDir('security-baseline-');
  const config = path.join(scratch, 'rules.yml');
  writeFileSync(config, 'rules: []\n');
  return { runDir: withExport(path.join(scratch, 'run')), cacheDir: path.join(scratch, 'cache'), config };
}

/** Lists the text of every file under `directory`. */
function readAllFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'utf8'));
}

/** Parses a JSON file. */
function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Records a baseline in the run directory after an export, and returns the directory. */
function withBaseline(runDir: string): string {
  withExport(runDir);
  updateRunRecord(runDir, (record) => ({
    ...record,
    baseline: {
      tools: [
        {
          name: 'gitleaks',
          version: null,
          route: null,
          commands: [],
          status: 'not-run',
          reason: 'not installed',
          detail: null,
          results: 0,
          output: null,
        },
      ],
    },
  }));
  return runDir;
}

/** Records an export of the fixture tree in the run directory, and returns the directory. */
function withExport(runDir: string): string {
  updateRunRecord(runDir, (record) => ({
    ...record,
    export: {
      commit: 'f'.repeat(40),
      root: FIXTURE_ROOT,
      scope: ['app'],
      exclude: [],
      out: FIXTURE_TREE,
      files: ['app/Dockerfile', 'app/config.js', 'app/package-lock.json', 'app/run.js'],
    },
  }));
  return runDir;
}

// endregion | Helpers

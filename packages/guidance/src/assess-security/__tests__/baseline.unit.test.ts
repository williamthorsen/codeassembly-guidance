import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import type { ScanDependencies } from '../scanners/scanner.ts';
import { ResultsFileSchema } from '../schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildFixtureTools } from '../test-utils/fixture-tools.ts';
import { readAllFiles } from '../test-utils/read-all-files.ts';
import { FIXTURE_ROOT, FIXTURE_TREE, PLANTED_VALUES } from '../test-utils/scanner-fixtures.ts';
import type { Invocation } from '../tools.ts';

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
        { name: 'gitleaks', status: 'ran', reason: null, counts: { results: 3 } },
        { name: 'hadolint', status: 'ran', reason: null, counts: { results: 4 } },
        { name: 'osv-scanner', status: 'ran', reason: null, counts: { results: 4 } },
        { name: 'semgrep', status: 'ran', reason: null, counts: { results: 2 } },
      ],
      secrets: expect.any(Array),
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

  it('reports every secret by location, including a history hit outside the scope', () => {
    const { runDir, cacheDir } = prepareRun();

    const result = runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir],
      buildContext('/nowhere', { scan: buildFixtureTools(['gitleaks'], []) }),
    );

    const sha = expect.stringMatching(/^[0-9a-f]{40}$/);
    expect(result).toMatchObject({
      ok: true,
      secrets: [
        { id: 'gitleaks-01', file: 'app/config.js', startLine: 1, commit: null, detail: 'tree', disposition: 'lead' },
        {
          id: 'gitleaks-02',
          file: 'ops/old.conf',
          startLine: 1,
          commit: sha,
          detail: 'history',
          disposition: 'out-of-scope',
        },
        { id: 'gitleaks-03', file: 'app/config.js', startLine: 1, commit: sha, detail: 'history', disposition: 'lead' },
      ],
    });
    const printed = JSON.stringify(result);
    for (const value of PLANTED_VALUES) expect(printed).not.toContain(value);
  });

  it('reports no secrets when the secret scan does not run', () => {
    const { runDir, cacheDir } = prepareRun();

    const result = runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir],
      buildContext('/nowhere', { scan: buildFixtureTools([], []) }),
    );

    expect(result).toMatchObject({ ok: true, secrets: [] });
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

  it('keeps an interrupted database download out of the cache, and downloads again on the next run', () => {
    const { runDir, cacheDir } = prepareRun();
    const fixtureTools = buildFixtureTools(['curl', 'osv-scanner'], []);
    const interrupted: ScanDependencies = {
      ...fixtureTools,
      runTool(invocation, scratch) {
        if (invocation.command !== '/bin/curl') return fixtureTools.runTool(invocation, scratch);
        writeFileSync(invocation.args[invocation.args.indexOf('--output') + 1] ?? '', 'partial');
        return { exitCode: 18, stdout: '', stderr: '' };
      },
    };

    runCli(['baseline', '--run-dir', runDir, '--cache-dir', cacheDir], buildContext('/nowhere', { scan: interrupted }));
    const retried = prepareRun().runDir;
    runCli(
      ['baseline', '--run-dir', retried, '--cache-dir', cacheDir],
      buildContext('/nowhere', { scan: buildFixtureTools(['curl', 'osv-scanner'], []) }),
    );

    expect(readRunRecord(runDir).baseline?.tools.find((tool) => tool.name === 'osv-scanner')).toMatchObject({
      status: 'failed',
      reason: 'downloading the npm database exited with code 18',
    });
    expect(readdirSync(path.join(cacheDir, 'osv-scalibr', 'npm'))).toEqual(['all.zip']);
    expect(readRunRecord(retried).baseline?.tools.find((tool) => tool.name === 'osv-scanner')?.detail).toBe(
      'offline databases: npm downloaded',
    );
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

  it.each([
    ['outside the root, as for a linked worktree', '/repos/main/.git', true],
    ['inside the root', `${FIXTURE_ROOT}/.git`, false],
  ])('mounts the common git directory for the history scan in an image when it is %s', (_label, common, mounted) => {
    const { runDir, cacheDir } = prepareRun();
    const calls: Invocation[] = [];
    const tools: ScanDependencies = { ...buildFixtureTools(['docker'], calls), git: () => `${common}\n` };

    runCli(
      ['baseline', '--run-dir', runDir, '--cache-dir', cacheDir, '--allow-fetch'],
      buildContext('/nowhere', { scan: tools }),
    );

    const history = calls.find((call) => call.args.includes('git') && call.args.includes('--redact'));
    expect(history?.args.includes(`${common}:${common}:ro`)).toBe(mounted);
    expect(history?.args).toContain(`${FIXTURE_ROOT}:${FIXTURE_ROOT}:ro`);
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
    expect(record).toMatchObject({ status: 'failed', reason: 'tree scan exited with code 2', counts: { results: 0 } });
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

/** Builds a run directory whose record holds an export of the fixture tree, and a semgrep config file. */
function prepareRun(): { runDir: string; cacheDir: string; config: string } {
  const scratch = makeScratchDir('security-baseline-');
  const config = path.join(scratch, 'rules.yml');
  writeFileSync(config, 'rules: []\n');
  return { runDir: withExport(path.join(scratch, 'run')), cacheDir: path.join(scratch, 'cache'), config };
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
          counts: { results: 0 },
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

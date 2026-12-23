import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { type PreflightOptions, resolveProjectDir, runPreflight } from '../preflight.ts';
import type { ScanDependencies } from '../scanners/scanner.ts';
import { buildContext } from '../test-utils/build-context.ts';
import type { Invocation } from '../tools.ts';

/** A machine without `CHROME_PATH` and without a browser at any known path. */
const NO_BROWSER = { chromePath: undefined, exists: () => false };

describe('runPreflight', () => {
  it('reports an installed scanner, a fetch-only one, and an unavailable one', () => {
    const report = runPreflight(buildOptions(makeScratchDir('preflight-')), buildMachine(['gitleaks', 'docker']));

    expect(report.scanners).toEqual([
      { name: 'gitleaks', status: 'installed', route: '/bin/gitleaks' },
      { name: 'hadolint', status: 'fetch-only', route: expect.stringMatching(/^image hadolint\/hadolint@sha256:/) },
      { name: 'osv-scanner', status: 'fetch-only', route: expect.stringMatching(/^image ghcr\.io\/google\/osv/) },
      {
        name: 'semgrep',
        status: 'unavailable',
        reason: 'semgrep is not installed, and uvx is not available to run it',
      },
    ]);
  });

  it('reports a running docker and the scanners whose fetch route needs it', () => {
    const calls: Invocation[] = [];
    const report = runPreflight(buildOptions(makeScratchDir('preflight-')), buildMachine(['docker', 'uvx'], 0, calls));

    expect(report.containerRuntime).toEqual({
      name: 'docker',
      installed: true,
      running: true,
      neededBy: ['gitleaks', 'hadolint', 'osv-scanner'],
    });
    expect(calls).toEqual([{ command: 'docker', args: ['info'], env: {} }]);
  });

  it('reports a docker whose daemon does not answer as not running', () => {
    const report = runPreflight(buildOptions(makeScratchDir('preflight-')), buildMachine(['docker'], 1));

    expect(report.containerRuntime).toMatchObject({ installed: true, running: false });
  });

  it('does not run docker when it is not installed', () => {
    const calls: Invocation[] = [];
    const report = runPreflight(buildOptions(makeScratchDir('preflight-')), buildMachine([], 0, calls));

    expect(report.containerRuntime).toMatchObject({ installed: false, running: false, neededBy: [] });
    expect(calls).toEqual([]);
  });

  it('reports a missing ruleset with the command that stages it', () => {
    const options = buildOptions(makeScratchDir('preflight-'));

    expect(runPreflight(options, buildMachine([])).semgrepRuleset).toEqual({
      path: options.rulesDir,
      exists: false,
      stageWith: `assess-security.mjs stage-semgrep-rules --rules-dir ${options.rulesDir}`,
    });
  });

  it("reports a staged ruleset's commit and rule count from its manifest", () => {
    const options = buildOptions(makeScratchDir('preflight-'));
    mkdirSync(options.rulesDir, { recursive: true });
    writeFileSync(
      path.join(options.rulesDir, 'manifest.json'),
      JSON.stringify({ source: 'https://example.test/rules', commit: 'abc123', rules: 7, stagedAt: '2026-01-01' }),
    );

    expect(runPreflight(options, buildMachine([])).semgrepRuleset).toEqual({
      path: options.rulesDir,
      exists: true,
      commit: 'abc123',
      rules: 7,
    });
  });

  it("lists the harness's project directories for a linked worktree and its main worktree", () => {
    const options = buildOptions(makeScratchDir('preflight-'), '/repos/app.worktrees/12');
    mkdirSync(resolveProjectDir(options.home, options.root), { recursive: true });

    expect(runPreflight(options, buildMachine([], 0, [], '/repos/app/.git')).deletionPaths).toEqual([
      {
        path: path.join(options.home, '.claude', 'projects', '-repos-app-worktrees-12'),
        purpose: 'Claude Code session transcripts and memory for /repos/app.worktrees/12',
        exists: true,
      },
      {
        path: path.join(options.home, '.claude', 'projects', '-repos-app'),
        purpose: 'Claude Code session transcripts and memory for /repos/app',
        exists: false,
      },
      {
        path: path.join(options.home, '.claude', 'history.jsonl'),
        purpose: 'Claude Code prompt history: delete the lines whose project is /repos/app.worktrees/12 or /repos/app',
        exists: false,
      },
    ]);
  });

  it("lists each session's file snapshots and the content pasted into the project's prompts", () => {
    const options = buildOptions(makeScratchDir('preflight-'));
    const claudeDir = path.join(options.home, '.claude');
    const projectDir = resolveProjectDir(options.home, options.root);
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(path.join(projectDir, 'session-a.jsonl'), '');
    mkdirSync(path.join(claudeDir, 'file-history', 'session-a'), { recursive: true });
    mkdirSync(path.join(claudeDir, 'paste-cache'), { recursive: true });
    writeFileSync(path.join(claudeDir, 'paste-cache', 'abc.txt'), '');
    writeFileSync(
      path.join(claudeDir, 'history.jsonl'),
      [
        JSON.stringify({ project: '/repo', pastedContents: { 1: { id: 1, type: 'text', contentHash: 'abc' } } }),
        JSON.stringify({ project: '/repo', pastedContents: { 1: { id: 1, type: 'text', contentHash: 'abc' } } }),
        JSON.stringify({ project: '/elsewhere', pastedContents: { 1: { id: 1, type: 'text', contentHash: 'other' } } }),
        'not json',
      ].join('\n'),
    );

    expect(
      runPreflight(options, buildMachine([])).deletionPaths.map(({ path: listed, exists }) => ({ listed, exists })),
    ).toEqual([
      { listed: projectDir, exists: true },
      { listed: path.join(claudeDir, 'file-history', 'session-a'), exists: true },
      { listed: path.join(claudeDir, 'history.jsonl'), exists: true },
      { listed: path.join(claudeDir, 'paste-cache', 'abc.txt'), exists: true },
    ]);
  });

  it('reports the browser that prints the PDF, and the reason when the machine has none', () => {
    const options = buildOptions(makeScratchDir('preflight-'));

    expect(runPreflight(options, buildMachine(['chromium'])).pdfRenderer).toEqual({
      status: 'available',
      path: '/bin/chromium',
    });
    expect(runPreflight(options, buildMachine([])).pdfRenderer).toEqual({
      status: 'unavailable',
      reason: 'no Chrome-family browser was found; install one, set CHROME_PATH, or pass --chrome',
    });
  });

  it("lists only the root's project directory and the history outside a repository", () => {
    const options = buildOptions(makeScratchDir('preflight-'));

    expect(runPreflight(options, buildMachine([])).deletionPaths).toHaveLength(2);
  });
});

describe('preflight command', () => {
  it('defaults the ruleset to the standing location under the home directory', () => {
    const home = makeScratchDir('preflight-home-');
    const result = runCli(['preflight', '--root', '/repo'], buildContext('/nowhere', { home }));

    expect(result).toMatchObject({
      ok: true,
      semgrepRuleset: { path: path.join(home, '.codeassembly', 'assess-security', 'semgrep-rules'), exists: false },
    });
  });

  it('refuses an empty --rules-dir', () => {
    const result = runCli(['preflight', '--rules-dir', ''], buildContext('/nowhere'));

    expect(result).toMatchObject({ ok: false, error: 'invalid-args' });
  });
});

// region | Helpers

/** Builds preflight options under a scratch home, for a repository at `root`. */
function buildOptions(home: string, root = '/repo'): PreflightOptions {
  return { root, home, rulesDir: path.join(home, 'rules'), chrome: undefined, browser: NO_BROWSER };
}

/**
 * Builds a machine whose `PATH` contains `commands`, whose `docker info` exits with `dockerExit`, and whose git
 * reports `commonDir` as the repository's common directory, or fails when it is undefined.
 */
function buildMachine(
  commands: readonly string[],
  dockerExit = 0,
  calls: Invocation[] = [],
  commonDir?: string,
): ScanDependencies {
  return {
    which: (command) => (commands.includes(command) ? `/bin/${command}` : undefined),
    runTool(invocation) {
      calls.push(invocation);
      return { exitCode: dockerExit, stdout: '', stderr: '' };
    },
    git() {
      if (commonDir === undefined) throw new Error('fatal: not a git repository');
      return `${commonDir}\n`;
    },
  };
}

// endregion | Helpers

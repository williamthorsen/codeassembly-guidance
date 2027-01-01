import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type CommandContext, executeCli, runCli } from '../cli.ts';
import { buildRankHelp } from '../rank-help.ts';
import { buildRecordPath, writeRecordFile } from '../store.ts';
import type { GitResult, GitRunner } from '../sync.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';
import { type GhRunner, ISSUE_LIST_LIMIT } from '../ticket-state.ts';
import { WARNING_CODES } from '../warning-codes.ts';

const NOW = new Date('2027-01-01T00:00:00Z');
const POLICY = {
  kind: 'code-health',
  skill: 'assess-code-health',
  inventory: 'workspace-packages',
  signals: { churn: { threshold: 0.25 }, age: { threshold: 180 }, 'rulebook-versions': { threshold: 1 } },
};

describe('runCli rank', () => {
  it('ranks never-assessed scopes first, scores the rest, and sets apart pending, gated, and missing scopes', async () => {
    const { context, repo, orphan } = makeFixture();

    const result = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      stdin: `${repo}\n\n${orphan}\n`,
    });

    expect(result).toMatchObject({ ok: true, generatedAt: NOW.toISOString() });
    const entries = result.ok ? result['entries'] : undefined;
    const apart = result.ok ? result['apart'] : undefined;
    expect(entries).toMatchObject([
      {
        scope: '.',
        skill: 'assess-code-health',
        status: 'never-assessed',
        score: null,
        lastRun: null,
        lastRecord: null,
      },
      {
        scope: 'packages/churned',
        skill: 'assess-code-health',
        status: 'scored',
        due: true,
        score: 1.6,
        signals: [
          { name: 'age', value: 200, threshold: 180 },
          { name: 'churn', value: 0.4, threshold: 0.25, ratio: 1.6 },
          { name: 'rulebook-versions', value: 1, threshold: 1, ratio: 1 },
        ],
      },
    ]);
    expect(apart).toMatchObject([
      { scope: 'packages/gated', skill: 'assess-code-health', status: 'gated' },
      { scope: 'packages/gone', skill: 'assess-code-health', status: 'missing' },
      { scope: 'packages/pending', skill: 'assess-code-health', status: 'pending' },
    ]);
    const warnings = result.ok ? result['warnings'] : undefined;
    expect(warnings).toEqual(
      expect.arrayContaining([
        { code: 'no-github-origin', message: `${orphan} does not have a GitHub origin remote; skipped` },
        expect.objectContaining({ code: 'scope-not-at-head', scope: 'packages/gone' }),
        expect.objectContaining({ code: 'set-apart-gated', scope: 'packages/gated' }),
        expect.objectContaining({ code: 'set-apart-missing', scope: 'packages/gone' }),
        expect.objectContaining({ code: 'set-apart-pending', scope: 'packages/pending' }),
      ]),
    );
  });

  it('codes the warnings that leave an entry unsafe to act on', async () => {
    const { context, repo } = makeFixture();
    const git: GitRunner = (cwd, args) => {
      const joined = args.join(' ');
      if (joined === 'rev-parse --show-toplevel' || joined.startsWith('rev-parse --abbrev-ref')) return ok('');
      if (joined === 'fetch --quiet') return { ok: false, message: 'could not resolve host' };
      return context.git(cwd, args);
    };
    const failing: GhRunner = () => ({ ok: false, message: 'HTTP 401' });
    const full: GhRunner = (args) =>
      args[1] === 'list' ? ok(JSON.stringify(Array.from({ length: ISSUE_LIST_LIMIT }, () => ({})))) : context.gh(args);

    const stale = await runCli(['rank', '--harness-dir', 'harness', '--json'], { ...context, git, stdin: repo });
    const unchecked = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      gh: failing,
      stdin: repo,
    });
    const truncated = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      gh: full,
      stdin: repo,
    });

    expect(codesOf(stale)).toContain('store-not-refreshed');
    expect(codesOf(unchecked)).toEqual(expect.arrayContaining(['pending-check-not-run', 'gated-check-not-run']));
    expect(codesOf(truncated)).toContain('open-issue-listing-truncated');
  });

  it("passes a probe's code through, codes an uncoded probe warning, and codes a failed probe", async () => {
    const { context, repo } = makeFixture();
    writeFileSync(
      path.join(context.home, 'harness', 'skills', 'assess-code-health', 'assessment-policy.json'),
      JSON.stringify({ ...POLICY, probe: { command: ['probe'] } }),
    );
    const output = {
      probeVersion: 2,
      kind: 'code-health',
      repository: 'owner/repo',
      scopes: [],
      warnings: [{ code: 'no-base-commit', message: 'no base' }, { message: 'uncoded' }],
    };

    const probed = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      runProbeCommand: () => ({ ok: true, stdout: JSON.stringify(output) }),
      stdin: repo,
    });
    const failed = await runCli(['rank', '--harness-dir', 'harness', '--json'], { ...context, stdin: repo });
    const garbled = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      runProbeCommand: () => ({ ok: true, stdout: 'not json' }),
      stdin: repo,
    });
    const invalid = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      runProbeCommand: () => ({ ok: true, stdout: JSON.stringify({ ...output, kind: 'security' }) }),
      stdin: repo,
    });

    expect(probed.ok ? probed['warnings'] : undefined).toEqual([
      { code: 'no-base-commit', message: 'no base', repository: 'owner/repo', kind: 'code-health' },
      { code: 'probe-warning', message: 'uncoded', repository: 'owner/repo', kind: 'code-health' },
    ]);
    expect(codesOf(failed)).toStrictEqual(['probe-failed']);
    expect(codesOf(garbled)).toStrictEqual(['probe-output-not-json']);
    expect(codesOf(invalid)).toStrictEqual(['probe-output-invalid']);
  });

  it('scores a probed scope whose last run cites no ticket without reading any ticket state', async () => {
    const { context, repo } = makeFixture();
    writeFileSync(
      path.join(context.home, 'harness', 'skills', 'assess-code-health', 'assessment-policy.json'),
      JSON.stringify({ ...POLICY, inventory: 'recorded', probe: { command: ['probe'] } }),
    );
    const viewed: string[][] = [];
    const output = {
      probeVersion: 2,
      kind: 'code-health',
      repository: 'owner/repo',
      scopes: [{ scope: '.', exists: true, lastRun: { time: '2026-12-27' }, signals: { age: { value: 360 } } }],
      warnings: [],
    };

    const result = await runCli(['rank', '--harness-dir', 'harness', '--json'], {
      ...context,
      gh: (args) => {
        if (args[1] === 'view') viewed.push([...args]);
        return context.gh(args);
      },
      runProbeCommand: () => ({ ok: true, stdout: JSON.stringify(output) }),
      stdin: repo,
    });

    expect(result).toMatchObject({
      ok: true,
      entries: [{ scope: '.', status: 'scored', score: 2, lastRun: { time: '2026-12-27' }, lastRecord: null }],
    });
    expect(viewed).toStrictEqual([]);
  });

  it('lists only the recorded scopes under the recorded inventory', async () => {
    const { context, repo } = makeFixture();
    writeFileSync(
      path.join(context.home, 'harness', 'skills', 'assess-code-health', 'assessment-policy.json'),
      JSON.stringify({ ...POLICY, inventory: 'recorded' }),
    );

    const result = await runCli(['rank', '--harness-dir', 'harness', '--json'], { ...context, stdin: `${repo}\n` });

    const entries = result.ok ? result['entries'] : undefined;
    expect(entries).toMatchObject([{ scope: 'packages/churned', status: 'scored' }]);
  });

  it('applies a threshold override from the global preferences', async () => {
    const { context, repo } = makeFixture(
      'assessment_records:\n  store: records\n  thresholds:\n    code-health:\n      churn: 0.8\n',
    );

    const result = await runCli(['rank', '--harness-dir', 'harness', '--kind', 'code-health'], {
      ...context,
      stdin: repo,
    });

    const entries = result.ok ? result['entries'] : [];
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scope: 'packages/churned',
          signals: expect.arrayContaining([
            { name: 'churn', value: 0.4, threshold: 0.8, ratio: 0.5, detail: '40 of 100 lines changed' },
          ]),
        }),
      ]),
    );
  });

  it('refuses a harness without a policy for the kind, and a missing --harness-dir as a usage error', async () => {
    const { context } = makeFixture();

    expect(await runCli(['rank', '--harness-dir', 'harness', '--kind', 'security'], context)).toMatchObject({
      ok: false,
      error: 'no-policies',
    });
    expect(await executeCli(['rank', '--json'], context)).toMatchObject({ exitCode: 2 });
  });

  it('returns an empty ranking for empty stdin', async () => {
    const { context } = makeFixture();

    expect(await runCli(['rank', '--harness-dir', 'harness', '--json'], context)).toMatchObject({
      ok: true,
      entries: [],
      apart: [],
    });
  });

  it('prints a table without --json', async () => {
    const { context, repo } = makeFixture();

    const { stdout, exitCode } = await executeCli(['rank', '--harness-dir', 'harness'], { ...context, stdin: repo });

    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/^#\s+Repository\s+Scope\s+Kind\s+Status\s+Score\s+Due\s+Highest signal$/m);
    expect(stdout).toMatch(
      /^2\s+owner\/repo\s+packages\/churned\s+code-health\s+scored\s+1\.60\s+yes\s+churn 0\.40\/0\.25$/m,
    );
    expect(stdout).toContain('Set apart:');
    expect(stdout).toContain('Warnings:');
  });

  it('ranks a moved scope under its current path and names the path of its record', async () => {
    const { context, repo } = makeFixture();
    const moved = buildRunRecord({ scope: 'packages/old', time: '2026-06-15T00:00:00Z', ticket: '#1' });
    writeRecordFile(buildRecordPath(path.join(context.home, 'store'), moved), moved);
    const git: GitRunner = (cwd, args) => {
      const joined = args.join(' ');
      if (joined === 'cat-file -e HEAD:packages/old') return { ok: false, message: 'not in HEAD' };
      if (joined.startsWith('ls-tree -r -z --name-only HEAD')) return ok('packages/moved/a.ts\0');
      if (joined.startsWith('ls-tree')) return ok('packages/old/a.ts\0');
      if (joined.startsWith('diff -z --name-status')) return ok('R100\0packages/old/a.ts\0packages/moved/a.ts\0');
      return context.git(cwd, args);
    };

    const json = await runCli(['rank', '--harness-dir', 'harness', '--json'], { ...context, git, stdin: repo });
    const table = await executeCli(['rank', '--harness-dir', 'harness'], { ...context, git, stdin: repo });

    const entries = json.ok ? json['entries'] : undefined;
    expect(entries).toContainEqual(
      expect.objectContaining({ scope: 'packages/moved', status: 'scored', movedFrom: 'packages/old' }),
    );
    expect(JSON.stringify(json.ok ? json['apart'] : [])).not.toContain('packages/old');
    expect(json.ok ? json['warnings'] : undefined).toContainEqual(
      expect.objectContaining({ code: 'scope-moved', scope: 'packages/moved' }),
    );
    expect(table.stdout).toMatch(/^\d+\s+owner\/repo\s+packages\/moved \(recorded at packages\/old\)\s+code-health/m);
  });

  it('prints a multi-line warning on one line', async () => {
    const { context, repo } = makeFixture();
    const gh: GhRunner = () => ({
      ok: false,
      message: 'HTTP 401: Requires authentication\nTry authenticating with: gh auth login',
    });

    const { stdout } = await executeCli(['rank', '--harness-dir', 'harness'], { ...context, gh, stdin: repo });

    expect(stdout).toContain(
      'owner/repo (code-health): the pending check did not run: HTTP 401: Requires authentication Try authenticating with: gh auth login\n',
    );
  });
});

describe(buildRankHelp, () => {
  it('documents every option of rank and its stdin', () => {
    const help = buildRankHelp();
    for (const option of ['--harness-dir', '--kind', '--json', 'Stdin', 'Exit codes']) expect(help).toContain(option);
    expect(help).toContain('each entry contains skill');
  });

  it('lists every warning code with its effect', () => {
    const help = buildRankHelp();
    for (const { code, effect } of WARNING_CODES)
      expect(help).toMatch(new RegExp(String.raw`^  ${code}\s+${effect}\s`, 'm'));
  });
});

// region | Helpers

/**
 * Builds a home with a store of records, a harness with the code-health policy and one deployed rulebook, a clone of
 * `owner/repo` without a workspace, and a clone without an origin, with git and gh answering from tables.
 */
function makeFixture(preferences = 'assessment_records:\n  store: records\n'): {
  context: CommandContext;
  repo: string;
  orphan: string;
} {
  const home = makeScratchDir('assessment-runs-rank-');
  const store = path.join(home, 'store');
  mkdirSync(path.join(home, '.agents'), { recursive: true });
  writeFileSync(path.join(home, '.agents', 'kb.yaml'), `kbs:\n  records:\n    path: ${store}\n`);
  writeFileSync(path.join(home, '.agents', 'preferences.yaml'), preferences);
  mkdirSync(path.join(home, 'harness', 'skills', 'assess-code-health'), { recursive: true });
  writeFileSync(
    path.join(home, 'harness', 'skills', 'assess-code-health', 'assessment-policy.json'),
    JSON.stringify(POLICY),
  );
  writeFileSync(
    path.join(home, 'harness', 'CLAUDE.md'),
    '<!-- rulebook:testing-conventions -->\n<!-- rulebook-version: 4 -->\n',
  );
  const repo = path.join(home, 'repo');
  const orphan = path.join(home, 'orphan');
  mkdirSync(repo);
  mkdirSync(orphan);
  writeFileSync(path.join(repo, 'package.json'), '{"name": "repo"}');

  const records = [
    buildRunRecord({ scope: 'packages/churned', time: '2026-06-15T00:00:00Z', ticket: '#1' }),
    buildRunRecord({ scope: 'packages/gated', ticket: '#5' }),
    buildRunRecord({ scope: 'packages/pending', ticket: '#1' }),
    buildRunRecord({ scope: 'packages/gone', ticket: '#1' }),
  ];
  for (const record of records) writeRecordFile(buildRecordPath(store, record), record);

  const git: GitRunner = (cwd, args) => {
    const joined = args.join(' ');
    if (joined === 'remote get-url origin') {
      return cwd === repo ? ok('git@github.com:owner/repo.git') : { ok: false, message: 'no such remote' };
    }
    if (joined === 'rev-parse --show-toplevel') return { ok: false, message: 'not a git repository' };
    if (joined === 'cat-file -e HEAD:packages/gone') return { ok: false, message: 'not in HEAD' };
    if (joined.startsWith('diff --numstat 4b825dc')) return ok('100\t0\tsrc.ts');
    if (joined.startsWith('diff --numstat')) return ok('30\t10\tsrc.ts');
    if (joined.startsWith('rev-list --count')) return ok('3');
    return ok('');
  };
  const gh: GhRunner = (args) => {
    if (args[1] === 'list') {
      return ok(
        JSON.stringify([
          {
            number: 9,
            url: 'https://github.com/owner/repo/issues/9',
            body: 'Run `assess-code-health` on `packages/pending`.',
          },
        ]),
      );
    }
    return ok(args[2] === 'https://github.com/owner/repo/issues/5' ? '{"state":"OPEN"}' : '{"state":"CLOSED"}');
  };
  return {
    context: {
      cwd: home,
      home,
      now: NOW,
      git,
      gh,
      runProbeCommand: () => ({ ok: false, message: 'the fixture policy does not name a probe command' }),
      stdin: '',
    },
    repo,
    orphan,
  };
}

/** Returns the code of each warning in a rank result. */
function codesOf(result: Awaited<ReturnType<typeof runCli>>): unknown[] {
  const warnings = result.ok ? result['warnings'] : undefined;
  return Array.isArray(warnings) ? warnings.map((warning: { code?: unknown }) => warning.code) : [];
}

function ok(stdout: string): GitResult {
  return { ok: true, stdout };
}

// endregion | Helpers

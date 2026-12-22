import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { SUCCESSOR_FILE } from '../records.ts';
import { readRunRecords } from '../records-file.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildRecordChain, type RunSpec } from '../test-utils/build-record-chain.ts';
import { buildObservation, buildRuling } from '../test-utils/build-records.ts';

describe('export', () => {
  let repo: string;
  let scratch: string;

  beforeEach(() => {
    scratch = makeScratchDir('security-export-');
    repo = path.join(scratch, 'repo');
    mkdirSync(repo);
    git('init', '--quiet', '--initial-branch=main');
    writeFile('.gitignore', '.env\n');
    writeFile('app/src/main.ts', 'export const main = 1;\n');
    writeFile('app/src/main.generated.ts', 'export const generated = 1;\n');
    writeFile('app/fixtures/sample.json', '{}\n');
    writeFile('other/readme.md', 'outside the scope\n');
    git('add', '--all');
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'init',
    );
    writeFile('app/src/uncommitted.ts', 'export const draft = 1;\n');
    writeFile('app/.env', 'TOKEN=value\n');
  });

  it('exports only the committed, scoped, non-excluded files and records them', () => {
    const runDir = path.join(scratch, 'run');
    const out = path.join(scratch, 'tree');

    const result = runCli(
      [
        'export',
        '--run-dir',
        runDir,
        '--root',
        repo,
        '--commit',
        'HEAD',
        '--out',
        out,
        '--scope',
        'app',
        '--exclude',
        'app/fixtures/**',
        '--exclude',
        '**/*.generated.ts',
        '--purpose',
        'rehearsal',
      ],
      buildContext(scratch),
    );

    const head = git('rev-parse', 'HEAD').trim();
    expect(result).toEqual({
      ok: true,
      commit: head,
      out,
      counts: { files: 1 },
      purpose: 'rehearsal',
      revealFlagged: false,
      runId: expect.any(String),
    });
    expect(readRunRecord(runDir).purpose).toBe('rehearsal');
    expect(readRunRecord(runDir).revealFlagged).toBeUndefined();
    expect(readRunRecord(runDir).export).toEqual({
      commit: head,
      root: repo,
      repository: 'repo',
      scope: ['app'],
      exclude: ['app/fixtures/**', '**/*.generated.ts'],
      out,
      files: ['app/src/main.ts'],
    });
  });

  it('records that flagged lines are revealed only when `--reveal-flagged` is given', () => {
    const runDir = path.join(scratch, 'run');
    const argv = [
      'export',
      '--run-dir',
      runDir,
      '--root',
      repo,
      '--commit',
      'HEAD',
      '--out',
      path.join(scratch, 'tree'),
    ];

    const result = runCli(
      [...argv, '--scope', 'app', '--purpose', 'review', '--reveal-flagged'],
      buildContext(scratch),
    );

    expect(result).toMatchObject({ ok: true, revealFlagged: true });
    expect(readRunRecord(runDir).revealFlagged).toBe(true);
  });

  it('refuses a non-empty --out and an unknown commit', () => {
    const out = path.join(scratch, 'tree');
    mkdirSync(out);
    writeFileSync(path.join(out, 'stale.ts'), '');
    const base = [
      'export',
      '--run-dir',
      path.join(scratch, 'run'),
      '--root',
      repo,
      '--scope',
      'app',
      '--purpose',
      'review',
    ];

    expect(runCli([...base, '--commit', 'HEAD', '--out', out], buildContext(scratch))).toMatchObject({
      ok: false,
      error: 'invalid-args',
    });
    expect(
      runCli([...base, '--commit', 'no-such-ref', '--out', path.join(scratch, 'fresh')], buildContext(scratch)),
    ).toMatchObject({ ok: false, error: 'git-failed' });
  });

  it('refuses a scope path that leaves the repository', () => {
    const argv = [
      'export',
      '--run-dir',
      path.join(scratch, 'run'),
      '--root',
      repo,
      '--commit',
      'HEAD',
      '--purpose',
      'review',
    ];

    expect(
      runCli([...argv, '--out', path.join(scratch, 'tree'), '--scope', '../elsewhere'], buildContext(scratch)),
    ).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it("records the main worktree's name as the repository when the root is a linked worktree", () => {
    const worktree = path.join(scratch, 'ticket-12');
    git('worktree', 'add', '--quiet', '--detach', worktree);

    const result = runCli(exportArgs(path.join(scratch, 'run'), worktree), buildContext(scratch));

    expect(result).toMatchObject({ ok: true });
    expect(readRunRecord(path.join(scratch, 'run')).export).toMatchObject({ root: worktree, repository: 'repo' });
  });

  describe('the run manifest', () => {
    it('records the resolved commit, the scope, and the exclusions of a first review', () => {
      const runDir = path.join(scratch, 'run');

      const result = runCli([...exportArgs(runDir), '--exclude', 'app/fixtures/**'], buildContext(scratch));

      expect(result).toMatchObject({ ok: true, runId: expect.any(String) });
      expect(readRunRecords(runDir)).toEqual([
        expect.objectContaining({
          type: 'run',
          by: { kind: 'agent', name: 'assess-security' },
          commit: git('rev-parse', 'HEAD').trim(),
          scope: ['app'],
          exclude: ['app/fixtures/**'],
          predecessor: null,
        }),
      ]);
    });

    it('records a sealed predecessor by path and run ID, and claims it', () => {
      const [predecessor = ''] = buildRecordChain(scratch, [sealedRun()]);
      const runDir = path.join(scratch, 'run');

      const result = runCli([...exportArgs(runDir), '--predecessor', predecessor], buildContext(scratch));

      expect(result).toMatchObject({ ok: true });
      expect(readRunRecords(runDir)[0]).toMatchObject({ predecessor: { path: predecessor } });
      expect(existsSync(path.join(predecessor, SUCCESSOR_FILE))).toBe(true);
    });

    it.each([
      [
        'an unsealed predecessor',
        () => buildRecordChain(scratch, [{ records: [buildObservation()] }])[0],
        'unsealed-predecessor',
      ],
      ['a predecessor without records', () => path.join(scratch, 'nowhere'), 'missing-records'],
      ['a predecessor that another run follows', () => claimedPredecessor(), 'forked-chain'],
    ])('refuses %s before it exports anything', (_case, buildPredecessor, error) => {
      const runDir = path.join(scratch, 'run');
      const out = path.join(scratch, 'tree');

      const result = runCli([...exportArgs(runDir), '--predecessor', buildPredecessor() ?? ''], buildContext(scratch));

      expect(result).toMatchObject({ ok: false, error });
      expect(existsSync(out)).toBe(false);
      expect(readRunRecord(runDir).export).toBeUndefined();
    });

    it('records nothing for a run begun under brief 14, and refuses a predecessor there', () => {
      const runDir = path.join(scratch, 'run');
      updateRunRecord(runDir, (record) => ({ ...record, briefVersion: 14 }));
      const [predecessor = ''] = buildRecordChain(scratch, [sealedRun()]);

      expect(runCli([...exportArgs(runDir), '--predecessor', predecessor], buildContext(scratch))).toMatchObject({
        ok: false,
        error: 'invalid-args',
      });
      expect(runCli(exportArgs(runDir), buildContext(scratch))).toMatchObject({ ok: true, runId: null });
      expect(existsSync(path.join(runDir, 'records.jsonl'))).toBe(false);
    });
  });

  // region | Helpers

  /** Returns the arguments of an export of `app` at HEAD into `tree` beside the run. */
  function exportArgs(runDir: string, root = repo): string[] {
    const out = path.join(scratch, 'tree');
    return [
      'export',
      '--run-dir',
      runDir,
      '--root',
      root,
      '--commit',
      'HEAD',
      '--out',
      out,
      '--scope',
      'app',
      '--purpose',
      'review',
    ];
  }

  /** Returns a sealed run whose successor claim names a run directory that exists. */
  function claimedPredecessor(): string {
    const [predecessor = ''] = buildRecordChain(scratch, [sealedRun()]);
    const claimant = path.join(scratch, 'claimant');
    mkdirSync(claimant);
    writeFileSync(path.join(predecessor, SUCCESSOR_FILE), JSON.stringify({ path: claimant, runId: 'x' }));
    return predecessor;
  }

  function git(...args: string[]): string {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  }

  function writeFile(relativePath: string, content: string): void {
    const file = path.join(repo, relativePath);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }

  // endregion | Helpers
});

// region | Helpers

/** Returns the spec of a first review with one ruled observation, sealed with the finding that it mints. */
function sealedRun(): RunSpec {
  return { records: [buildObservation(), buildRuling()], minted: [{ finding: 'M01', observation: 'O01' }] };
}

// endregion | Helpers

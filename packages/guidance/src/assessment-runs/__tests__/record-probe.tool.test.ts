import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runRecordProbe } from '../record-probe.ts';
import { realGitRunner } from '../sync.ts';
import { buildRunRecord } from '../test-utils/build-run-record.ts';

const NOW = new Date('2027-01-01T00:00:00Z');

describe('runRecordProbe against a real repository', () => {
  it('measures churn with and without exclusions, and age only when a commit touched the scope', () => {
    const { repo, first } = makeHistory();
    const record = buildRunRecord({ scope: 'pkg', commit: first, time: '2026-03-01T00:00:00Z', rulebooks: [] });

    const plain = probe(repo, record, []);
    const excluding = probe(repo, record, ['**/pnpm-lock.yaml']);
    const untouched = probe(repo, buildRunRecord({ ...record, scope: 'other' }), []);

    // pkg has 10 source lines and 30 lockfile lines at HEAD; the second commit added 5 of each.
    expect(plain.signals['churn']?.value).toBeCloseTo(10 / 40);
    expect(excluding.signals['churn']?.value).toBeCloseTo(5 / 10);
    expect(plain.signals['age']?.value).toBe(306);
    expect(untouched.signals['age']?.value).toBe(0);
  });

  it('counts a changed watched file inside the scope, honouring exclusions and ignoring other paths', () => {
    const { repo, first } = makeHistory();
    writeLines(repo, 'pkg/auth/session.ts', 2);
    writeLines(repo, 'pkg/vendor/auth/x.ts', 2);
    writeLines(repo, 'other/pnpm-lock.yaml', 2);
    commit(repo, '2026-07-01T00:00:00Z');
    const record = buildRunRecord({ scope: 'pkg', commit: first, time: '2026-03-01T00:00:00Z', rulebooks: [] });

    const output = runRecordProbe({
      request: {
        ...request(repo, []),
        signals: {
          'watched-files': {
            threshold: 1,
            include: ['**/pnpm-lock.yaml', '**/auth/**'],
            exclude: ['**/vendor/**'],
          },
        },
      },
      records: [{ scope: 'pkg', newest: record, warnings: [] }],
      currentRulebooks: new Map(),
      now: NOW,
      git: realGitRunner,
    });

    expect(output.scopes[0]?.signals['watched-files']).toEqual({
      value: 2,
      detail: 'pkg/auth/session.ts, pkg/pnpm-lock.yaml',
    });
  });

  it('falls back from an unreachable commit to the last commit before the record time', () => {
    const { repo } = makeHistory();
    const record = buildRunRecord({ scope: 'pkg', commit: 'f'.repeat(40), time: '2026-03-01T00:00:00Z' });

    const output = runRecordProbe({
      request: request(repo, []),
      records: [{ scope: 'pkg', newest: record, warnings: [] }],
      currentRulebooks: new Map(),
      now: NOW,
      git: realGitRunner,
    });

    expect(output.scopes[0]?.signals['churn']?.value).toBeCloseTo(10 / 40);
    expect(output.warnings).toEqual([
      { code: 'assessed-commit-unreachable', scope: 'pkg', message: expect.stringContaining('is not reachable') },
    ]);
  });
});

describe('runRecordProbe on a recorded scope that is missing at HEAD', () => {
  it('ranks a moved scope under its current path from its record, counting only the edits after the move', () => {
    const { repo } = makeHistory();
    const before = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['mv', 'pkg', 'moved']);
    writeLines(repo, 'moved/src.ts', 12);
    commit(repo, '2026-07-01T00:00:00Z');
    const record = buildRunRecord({ scope: 'pkg', commit: before, time: '2026-03-01T00:00:00Z', rulebooks: [] });

    const output = runRecordProbe({
      request: { ...request(repo, []), scopes: ['moved'] },
      records: [{ scope: 'pkg', newest: record, warnings: [] }],
      currentRulebooks: new Map(),
      now: NOW,
      git: realGitRunner,
    });

    expect(output.scopes.map((scope) => scope.scope)).toEqual(['moved']);
    expect(output.scopes[0]).toMatchObject({ exists: true, movedFrom: 'pkg', lastRecord: record });
    // After the move, the source gained 2 lines, over 42 lines at HEAD.
    expect(output.scopes[0]?.signals['churn']?.value).toBeCloseTo(2 / 42);
    expect(output.scopes[0]?.signals['age']?.value).toBe(306);
    expect(output.warnings).toEqual([
      { code: 'scope-moved', scope: 'moved', message: 'the scope pkg moved to moved; measured from its record at pkg' },
    ]);
  });

  it('does not count a move without edits as touching the scope', () => {
    const { repo } = makeHistory();
    const before = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['mv', 'pkg', 'moved']);
    commit(repo, '2026-07-01T00:00:00Z');

    const output = probeAll(repo, buildRunRecord({ scope: 'pkg', commit: before, time: '2026-03-01T00:00:00Z' }));

    expect(output.scopes[0]).toMatchObject({ scope: 'moved', movedFrom: 'pkg' });
    expect(output.scopes[0]?.signals['churn']?.value).toBe(0);
    expect(output.scopes[0]?.signals['age']).toEqual({ value: 0, detail: 'no commit touched the scope since the run' });
  });

  it('counts toward the majority a file that was edited too much for rename detection', () => {
    const { repo } = makeHistory();
    writeLines(repo, 'svc/index.ts', 20);
    writeFileSync(path.join(repo, 'svc/package.json'), '{"name": "svc"}\n');
    commit(repo, '2026-06-15T00:00:00Z');
    const before = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['mv', 'svc', 'service']);
    writeFileSync(path.join(repo, 'service/package.json'), '{"name": "service"}\n');
    commit(repo, '2026-07-01T00:00:00Z');

    const output = probeAll(repo, buildRunRecord({ scope: 'svc', commit: before, time: '2026-03-01T00:00:00Z' }));

    // Rename detection follows only index.ts, 1 of the 2 files; package.json counts once service is found.
    expect(output.scopes.map((scope) => [scope.scope, scope.movedFrom])).toEqual([['service', 'svc']]);
  });

  it('follows a chain of moves to the last path', () => {
    const { repo } = makeHistory();
    const before = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['mv', 'pkg', 'middle']);
    commit(repo, '2026-07-01T00:00:00Z');
    mkdirSync(path.join(repo, 'apps'));
    git(repo, ['mv', 'middle', 'apps/last']);
    commit(repo, '2026-08-01T00:00:00Z');

    const output = probeAll(repo, buildRunRecord({ scope: 'pkg', commit: before, time: '2026-03-01T00:00:00Z' }));

    expect(output.scopes.map((scope) => [scope.scope, scope.movedFrom])).toEqual([['apps/last', 'pkg']]);
  });

  it('sets a deleted scope apart as missing', () => {
    const { repo, first } = makeHistory();
    git(repo, ['rm', '-r', '--quiet', 'pkg']);
    commit(repo, '2026-07-01T00:00:00Z');

    const output = probeAll(repo, buildRunRecord({ scope: 'pkg', commit: first, time: '2026-03-01T00:00:00Z' }));

    expect(output.scopes[0]).toMatchObject({ scope: 'pkg', exists: false, signals: {} });
    expect(output.warnings).toEqual([
      { code: 'scope-not-at-head', scope: 'pkg', message: 'the scope pkg does not exist at HEAD' },
    ]);
  });

  it('sets a scope apart as missing when its files split with no majority', () => {
    const { repo } = makeHistory();
    const before = git(repo, ['rev-parse', 'HEAD']);
    mkdirSync(path.join(repo, 'left'));
    mkdirSync(path.join(repo, 'right'));
    git(repo, ['mv', 'pkg/src.ts', 'left/src.ts']);
    git(repo, ['mv', 'pkg/pnpm-lock.yaml', 'right/pnpm-lock.yaml']);
    commit(repo, '2026-07-01T00:00:00Z');

    const output = probeAll(repo, buildRunRecord({ scope: 'pkg', commit: before, time: '2026-03-01T00:00:00Z' }));

    expect(output.scopes[0]).toMatchObject({ scope: 'pkg', exists: false });
    expect(output.warnings).toEqual([
      {
        code: 'scope-moved-without-majority',
        scope: 'pkg',
        message:
          'the scope pkg does not exist at HEAD; its files moved to left (1 of 2), right (1 of 2), with no majority',
      },
    ]);
  });
});

// region | Helpers

/** Builds a repository with two commits in `pkg` (January and June 2026) and one in `other` (January). */
function makeHistory(): { repo: string; first: string } {
  const repo = makeScratchDir('record-probe-');
  git(repo, ['init', '--quiet', '--initial-branch=main']);
  writeLines(repo, 'pkg/src.ts', 5);
  writeLines(repo, 'pkg/pnpm-lock.yaml', 25);
  writeLines(repo, 'other/a.ts', 3);
  commit(repo, '2026-01-01T00:00:00Z');
  const first = git(repo, ['rev-parse', 'HEAD']);
  writeLines(repo, 'pkg/src.ts', 10);
  writeLines(repo, 'pkg/pnpm-lock.yaml', 30);
  commit(repo, '2026-06-01T00:00:00Z');
  return { repo, first };
}

/** Stages everything and commits it at `date`. */
function commit(repo: string, date: string): void {
  git(repo, ['add', '--all']);
  git(repo, ['commit', '--quiet', '--no-verify', '--no-gpg-sign', '--message', date], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  });
}

/** Runs git in `repo` with a fixed identity, returning its trimmed stdout. */
function git(repo: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim();
}

/** Probes one recorded scope with the churn and age signals. */
function probe(repo: string, record: ReturnType<typeof buildRunRecord>, exclude: string[]) {
  const output = runRecordProbe({
    request: request(repo, exclude),
    records: [{ scope: record.scope, newest: record, warnings: [] }],
    currentRulebooks: new Map(),
    now: NOW,
    git: realGitRunner,
  });
  const scope = output.scopes.find((entry) => entry.scope === record.scope);
  if (scope === undefined) throw new Error(`the probe did not report ${record.scope}`);
  return scope;
}

/** Probes one record with the churn and age signals, returning the whole output. */
function probeAll(repo: string, record: ReturnType<typeof buildRunRecord>) {
  return runRecordProbe({
    request: request(repo, []),
    records: [{ scope: record.scope, newest: record, warnings: [] }],
    currentRulebooks: new Map(),
    now: NOW,
    git: realGitRunner,
  });
}

/** Builds a request for churn and age, with `exclude` on both. */
function request(repo: string, exclude: string[]) {
  return {
    repositoryPath: repo,
    repository: 'owner/repo',
    kind: 'code-health',
    scopes: [],
    signals: { churn: { threshold: 0.25, exclude }, age: { threshold: 180, exclude } },
  };
}

/** Writes a file of `count` numbered lines, creating its directory. */
function writeLines(repo: string, file: string, count: number): void {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), Array.from({ length: count }, (_, index) => `line ${index}\n`).join(''));
}

// endregion | Helpers

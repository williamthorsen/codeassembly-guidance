import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';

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
    });
    expect(readRunRecord(runDir).purpose).toBe('rehearsal');
    expect(readRunRecord(runDir).revealFlagged).toBeUndefined();
    expect(readRunRecord(runDir).export).toEqual({
      commit: head,
      root: repo,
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

  // region | Helpers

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

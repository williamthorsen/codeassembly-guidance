import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runPrepare } from '../cli.ts';
import type { SyncRun } from '../run-sync.ts';

describe('prepare-client-clone against a real repository', () => {
  let root: string;
  let clone: string;
  let home: string;

  beforeEach(() => {
    root = makeScratchDir('client-clone-e2e-');
    clone = path.join(root, 'clone');
    home = path.join(root, 'home');
    write(clone, 'package.json', JSON.stringify({ scripts: { deploy: 'vercel --prod' } }));
    write(clone, 'CLAUDE.md', '# Client guidance\n');
    git('init', '--quiet', '--initial-branch=main');
    git('add', '--all');
    git('commit', '--quiet', '--message', 'client');
    write(home, '.agents/kb.yaml', `kbs:\n  engagement:\n    path: ${path.join(root, 'kb')}\n`);
    write(home, '.agents/codeassembly.yaml', 'sources:\n  - name: guidance\n    path: ~/content\n');
    write(home, 'content/collections/client-engagement.md', '');
    write(root, 'classification.json', JSON.stringify({ entryPoints: [{ id: 'package:.:deploy', class: 'deploy' }] }));
  });

  it('leaves a clean tree and the tracked files unchanged, and a rerun does not duplicate an exclude line', async () => {
    await prepare();
    const exclude = readFileSync(path.join(clone, '.git', 'info', 'exclude'), 'utf8');
    await prepare();

    expect(git('status', '--porcelain')).toBe('');
    expect(git('diff', '--name-only', 'HEAD')).toBe('');
    expect(readFileSync(path.join(clone, '.git', 'info', 'exclude'), 'utf8')).toBe(exclude);
    expect(await run('verify')).toMatchObject({
      ok: true,
      clean: true,
      missing: { denyRules: [], allowWrite: [], excludes: [] },
    });
  });

  /** Runs apply, then a sync that creates the files that `codeassembly sync` deploys for Claude Code. */
  async function prepare(): Promise<void> {
    const kbFlags = ['--kb', 'engagement', '--classification', path.join(root, 'classification.json')];
    expect(await run('apply', kbFlags)).toMatchObject({ ok: true });
    const sync = (): SyncRun => {
      write(clone, 'CLAUDE.local.md', '# Engagement conduct\n');
      write(clone, '.claude/skills/_sources/guidance/rule.md', '');
      return { status: 0, stderr: '', missing: false };
    };
    expect(await run('sync', [], sync)).toMatchObject({ ok: true });
  }

  async function run(subcommand: string, extra: string[] = [], runSync?: () => SyncRun): Promise<unknown> {
    return runPrepare({
      argv: [subcommand, '--clone', clone, '--kb-home', home, ...extra],
      cwd: root,
      home,
      pathDirs: [],
      ...(runSync !== undefined && { runSync }),
    });
  }

  /** Runs git in the clone with a fixed author, returning its stdout. */
  function git(...args: string[]): string {
    return execFileSync('git', ['-C', clone, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args], {
      encoding: 'utf8',
    });
  }
});

// region | Helpers

function write(dir: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}

// endregion | Helpers

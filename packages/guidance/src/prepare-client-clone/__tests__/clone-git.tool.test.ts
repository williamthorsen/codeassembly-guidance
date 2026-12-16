import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { realCloneGit } from '../clone-git.ts';

describe('realCloneGit', () => {
  let clone: string;

  beforeEach(() => {
    clone = makeScratchDir('client-clone-git-');
    git('init', '--quiet', '--initial-branch=main');
    write('.gitignore', '.env\nnode_modules/\n');
    write('package.json', '{}');
    git('add', '--all');
    git('commit', '--quiet', '--message', 'first');
    write('.env', 'SECRET=x');
    write('node_modules/pkg/index.js', '');
    write('notes/todo.md', '');
  });

  it('lists tracked and unignored files, and ignored files without ignored directories', () => {
    expect(realCloneGit.listFiles(clone).toSorted()).toStrictEqual(['.gitignore', 'notes/todo.md', 'package.json']);
    expect(realCloneGit.listIgnoredFiles(clone)).toStrictEqual(['.env']);
  });

  it('lists a wholly untracked directory as one entry', () => {
    expect(realCloneGit.listUntracked(clone)).toStrictEqual(['notes/']);
  });

  it('leaves out a directory whose only contents are ignored', () => {
    write('config/.env', 'SECRET=x');

    expect(realCloneGit.listUntracked(clone)).toStrictEqual(['notes/']);
  });

  it('reports the status, tracked and ignored paths, and changed tracked files', () => {
    write('package.json', '{"name": "x"}');

    expect(realCloneGit.listStatus(clone)).toStrictEqual([' M package.json', '?? notes/']);
    expect(realCloneGit.isTracked(clone, 'package.json')).toBe(true);
    expect(realCloneGit.isTracked(clone, 'notes/todo.md')).toBe(false);
    expect(realCloneGit.isIgnored(clone, '.env')).toBe(true);
    expect(realCloneGit.listChangedTracked(clone)).toStrictEqual(['package.json']);
  });

  it('resolves the top level and the exclude file', () => {
    expect(realCloneGit.findTopLevel(path.join(clone, 'notes'))).toBe(clone);
    expect(realCloneGit.findGitPath(clone, 'info/exclude')).toBe(path.join(clone, '.git', 'info', 'exclude'));
    expect(realCloneGit.findTopLevel(path.dirname(clone))).toBeUndefined();
  });

  /** Runs git in the scratch repository with a fixed author, returning its stdout. */
  function git(...args: string[]): string {
    return execFileSync('git', ['-C', clone, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args], {
      encoding: 'utf8',
    });
  }

  function write(file: string, content: string): void {
    mkdirSync(path.dirname(path.join(clone, file)), { recursive: true });
    writeFileSync(path.join(clone, file), content);
  }
});

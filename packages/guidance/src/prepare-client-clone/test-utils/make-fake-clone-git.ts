import path from 'node:path';

import type { CloneGit } from '../clone-git.ts';

/** The fixed answers of a fake clone adapter; each list is read through a getter so that a test can change it. */
export interface FakeCloneGitAnswers {
  files?: string[];
  ignoredFiles?: string[];
  ignored?: Set<string>;
  status?: string[];
  tracked?: Set<string>;
  untracked?: string[];
  changedTracked?: string[];
}

/** Builds a clone adapter that answers for `cloneDir` from `answers`, keeping the git directory under `.git/`. */
export function makeFakeCloneGit(cloneDir: string, answers: FakeCloneGitAnswers = {}): CloneGit {
  return {
    findTopLevel: (dir) => (path.resolve(dir) === path.resolve(cloneDir) ? cloneDir : undefined),
    findGitPath: (_dir, name) => path.join(cloneDir, '.git', name),
    listStatus: () => answers.status ?? [],
    listFiles: () => answers.files ?? [],
    listIgnoredFiles: () => answers.ignoredFiles ?? [],
    listUntracked: () => answers.untracked ?? [],
    listChangedTracked: () => answers.changedTracked ?? [],
    isIgnored: (_dir, file) => answers.ignored?.has(file) ?? false,
    isTracked: (_dir, file) => answers.tracked?.has(file) ?? false,
  };
}

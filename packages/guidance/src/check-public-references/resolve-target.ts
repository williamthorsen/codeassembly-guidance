import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { Target } from './check-public-references.ts';

// An HTTPS, `ssh://`, or scp-style remote on github.com, with an optional `.git` suffix.
const GITHUB_REMOTE_PATTERN =
  /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/[^@/]+@|[^@/:]+@)github\.com[:/]([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/i;

const REPO_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

const execFileAsync = promisify(execFile);

/** Reports whether `value` has the `<owner>/<name>` form that `--repo` takes. */
export function isRepoName(value: string): boolean {
  return REPO_PATTERN.test(value);
}

/** Returns the URL of the working directory's `origin` remote, or `undefined` outside a repository or without one. */
export async function readOriginUrl(): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin']);
    return stdout.trim();
  } catch {
    return undefined;
  }
}

/**
 * Resolves the repository that a text is written to: `repo` when it is given, otherwise the working directory's
 * `origin` remote, which is a GitHub repository when the remote is on github.com and `other` when it is not.
 */
export async function resolveTarget(
  repo: string | undefined,
  readOrigin: () => Promise<string | undefined>,
): Promise<Target> {
  if (repo !== undefined) {
    return { kind: 'github', repo };
  }
  const url = await readOrigin();
  const match = url === undefined ? null : GITHUB_REMOTE_PATTERN.exec(url);
  const [, owner, name] = match ?? [];
  return owner === undefined || name === undefined ? { kind: 'other' } : { kind: 'github', repo: `${owner}/${name}` };
}

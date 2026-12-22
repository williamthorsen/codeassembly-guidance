/** The main worktree of a git repository, which names the repository when a review runs from a linked worktree. */
import path from 'node:path';

/**
 * Returns the main worktree of the repository at `root`, or undefined when `root` is not in a repository or the
 * repository does not have a main worktree, as a bare repository does not.
 */
export function findMainWorktree(
  root: string,
  git: (args: readonly string[], root: string) => string,
): string | undefined {
  let commonDir: string;
  try {
    commonDir = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], root).trim();
  } catch {
    return undefined;
  }
  return path.basename(commonDir) === '.git' ? path.dirname(commonDir) : undefined;
}

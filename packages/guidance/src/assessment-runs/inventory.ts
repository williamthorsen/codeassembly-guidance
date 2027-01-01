/**
 * Lists the scopes that a kind's policy inventories in one clone.
 */
import path from 'node:path';

import { discoverWorkspaceDirs } from '../describe-change/resolve-scopes.ts';
import type { AssessmentPolicy } from './policy.ts';

/**
 * Returns the inventory's scopes as repository-relative paths: the workspace packages, or the whole repository (`.`)
 * when the inventory is `repository` or the clone does not declare a workspace. The `recorded` inventory lists none,
 * so that the probe measures only the scopes that the store holds records of.
 */
export function listInventoryScopes(repositoryPath: string, inventory: AssessmentPolicy['inventory']): string[] {
  if (inventory === 'recorded') return [];
  if (inventory === 'repository') return ['.'];
  const root = path.resolve(repositoryPath);
  const scopes = discoverWorkspaceDirs(root)
    .map((dir) => path.relative(root, path.resolve(dir)).split(path.sep).join('/'))
    .filter((scope) => scope !== '' && !scope.startsWith('..'))
    .toSorted();
  return scopes.length === 0 ? ['.'] : scopes;
}

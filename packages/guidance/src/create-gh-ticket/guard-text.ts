import { describeError } from '@williamthorsen/toolbelt.errors';

import {
  checkPublicReferences,
  type CheckResult,
  formatRefusals,
} from '../check-public-references/check-public-references.ts';
import { resolveTarget } from '../check-public-references/resolve-target.ts';
import type { GhRunner } from '../shared/gh.ts';

/** The effects that the public-reference check reaches through, so that tests can replace them. */
export interface GuardDeps {
  gh: GhRunner;
  /** Returns the URL of the working directory's `origin` remote, or `undefined` when it has none. */
  readOriginUrl: () => Promise<string | undefined>;
}

/** Whether a text may be written to its target, or why that could not be decided. */
export type GuardVerdict =
  { kind: 'pass' } | { kind: 'refuse'; refused: string[]; stderr: string } | { kind: 'unreadable'; warning: string };

/**
 * Checks `text` against the repository that it is written to: `repo`, or the origin remote without one. Returns
 * `unreadable` when the target's visibility or the authenticated user cannot be read, because nothing was checked.
 */
export async function guardText(text: string, repo: string | undefined, deps: GuardDeps): Promise<GuardVerdict> {
  let result: CheckResult;
  try {
    result = await checkPublicReferences(await resolveTarget(repo, deps.readOriginUrl), text, deps.gh);
  } catch (error) {
    return { kind: 'unreadable', warning: describeError(error) };
  }
  return result.verdict === 'pass'
    ? { kind: 'pass' }
    : { kind: 'refuse', refused: result.refused, stderr: formatRefusals(result, 'create-gh-ticket') };
}

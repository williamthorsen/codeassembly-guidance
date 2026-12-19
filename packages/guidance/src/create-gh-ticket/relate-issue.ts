import type { GhRunner } from '../shared/gh.ts';
import { describeGhFailure, listRepoArgs, type PartOutcome } from './part-outcome.ts';

/** The relationships to apply to issue `number`; `blockedBy` and `blocking` are comma-separated references. */
export interface RelateRequest {
  blockedBy: string | undefined;
  blocking: string | undefined;
  number: number;
  parent: string | undefined;
  repo: string | undefined;
}

/**
 * Applies every requested relationship with one `gh issue edit` call, and reports each target as applied, or as
 * skipped with `gh`'s error when the call fails. Does not call `gh` when the request does not name a relationship
 * with a non-empty value.
 */
export async function relateIssue(request: RelateRequest, gh: GhRunner): Promise<PartOutcome> {
  // These flags are native to gh 2.94 and later. The REST dependencies endpoint is not an equivalent: It takes an
  // issue's database `id` rather than its number.
  const relationships: { flag: string; name: string; value: string }[] = [];
  for (const [flag, name, value] of [
    ['--parent', 'parent', request.parent],
    ['--add-blocked-by', 'blocked-by', request.blockedBy],
    ['--add-blocking', 'blocking', request.blocking],
  ] as const) {
    // Treat an empty value as absent, because `gh issue edit` fails on one and skips every other relationship.
    if (value !== undefined && value.trim() !== '') {
      relationships.push({ flag, name, value });
    }
  }
  if (relationships.length === 0) {
    return { exitCode: 0, output: { applied: [], skipped: [] }, stderr: '' };
  }

  const result = await gh([
    'issue',
    'edit',
    String(request.number),
    ...relationships.flatMap(({ flag, value }) => [flag, value]),
    ...listRepoArgs(request.repo),
  ]);
  const targets = relationships.flatMap(({ name, value }) =>
    value.split(',').map((target) => ({ relationship: name, target: target.trim() })),
  );
  if (result.exitCode === 0) {
    return { exitCode: 0, output: { applied: targets, skipped: [] }, stderr: '' };
  }
  const reason = describeGhFailure(result);
  return {
    exitCode: 0,
    output: { applied: [], skipped: targets.map((target) => ({ ...target, reason })) },
    stderr: '',
  };
}

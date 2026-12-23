import type { RunnerCall } from '../../test-utils/fake-runner.ts';
import { CLOSED_ISSUES, CROSS_REPOSITORY_ISSUES, type ISSUES, MERGED_PULL_REQUEST } from './issue-fixtures.ts';

/**
 * Answers the fake runner's `gh` calls with the open `issues`, the closed issues, and a closing PR for #10;
 * `gh issue view` reads an issue by its number in `owner/repo` or by its URL, and returns `MERGED_PULL_REQUEST` for
 * its number.
 */
export function respond(call: RunnerCall, issues: typeof ISSUES): string | undefined {
  const [first, second] = call.args;
  if (first === 'repo') return JSON.stringify({ nameWithOwner: 'owner/repo', defaultBranchRef: { name: 'main' } });
  if (first === 'issue' && second === 'view') {
    const requested = call.args[2] ?? '';
    if (requested === String(MERGED_PULL_REQUEST.number)) return JSON.stringify(MERGED_PULL_REQUEST);
    const url = requested.startsWith('https://') ? requested : `https://github.com/owner/repo/issues/${requested}`;
    const viewable = [...issues, ...CLOSED_ISSUES, CROSS_REPOSITORY_ISSUES.child, CROSS_REPOSITORY_ISSUES.parent];
    const issue = viewable.find((candidate) => candidate.url === url);
    return issue === undefined ? undefined : JSON.stringify(issue);
  }
  if (first === 'issue') return JSON.stringify(issues);
  if (first === 'pr') {
    return JSON.stringify([
      {
        number: 50,
        title: 'Fix the uploader',
        body: '',
        mergedAt: '2026-03-01T00:00:00Z',
        closingIssuesReferences: [{ number: 10, repository: { name: 'repo', owner: { login: 'owner' } } }],
      },
    ]);
  }
  return undefined;
}

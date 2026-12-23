import type { Issue } from '../groom-backlog/types.ts';

/**
 * Builds an open issue in `owner/repo` without labels, comments, or relations, overridden by `overrides`; its URL
 * follows its number.
 */
export function buildIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    assignees: [],
    blockedBy: [],
    body: 'Body',
    closedAt: null,
    comments: [],
    createdAt: '2026-01-01T00:00:00Z',
    labels: [],
    milestone: null,
    number: 10,
    parent: null,
    state: 'open',
    subIssues: { completed: 0, total: 0 },
    title: 'Ticket',
    updatedAt: '2026-02-01T00:00:00Z',
    url: buildIssueUrl(overrides.number ?? 10),
    ...overrides,
  };
}

/** Builds the reference to issue `number` of `repository` that `Issue.parent` holds. */
export function buildIssueRef(number: number, repository = 'owner/repo'): { number: number; url: string } {
  return { number, url: buildIssueUrl(number, repository) };
}

/** Builds the GitHub URL of issue `number` of `repository`. */
export function buildIssueUrl(number: number, repository = 'owner/repo'): string {
  return `https://github.com/${repository}/issues/${number}`;
}

import { renderMarker } from '../marker.ts';

// The relation fields precede the issue lists, which spread them when the module loads.
/** The URL of the parent in another repository of `CROSS_REPOSITORY_ISSUES`. */
const OTHER_PARENT_URL = 'https://github.com/owner/other/issues/10';

/** The `gh` relation fields of an issue that does not have any relations. */
const NO_RELATIONS = {
  state: 'OPEN',
  closedAt: null,
  assignees: [],
  milestone: null,
  parent: null,
  blockedBy: { nodes: [], totalCount: 0 },
  subIssuesSummary: { completed: 0, percentCompleted: 0, total: 0 },
};

/** Builds an assessment record of ticket `number` in `run`. */
export function assessment(run: string, number: number, assessedAt: string): Record<string, unknown> {
  return {
    run,
    kind: 'assessment',
    number,
    assessedAt,
    sha: 'abc1234',
    ticketUpdatedAt: '2026-01-01T00:00:00Z',
    verdicts: { drift: 'none', relevance: 'uncertain', progress: 'none', advisability: 'advisable', complexity: null },
    recommendation: 'escalate',
    confidence: 'medium',
    reason: 'Unclear',
    relatedTickets: [],
    inProgress: null,
  };
}

/** The closed issues that the fake `gh issue view` returns. */
export const CLOSED_ISSUES = [19, 20, 21].map((number) => ({
  number,
  title: `Closed ticket ${number}`,
  body: 'Body',
  url: `https://github.com/owner/repo/issues/${number}`,
  ...NO_RELATIONS,
  state: 'CLOSED',
  createdAt: '2026-08-01T00:00:00Z',
  updatedAt: `2026-08-${number - 5}T00:00:00Z`,
  closedAt: `2026-08-${number - 5}T00:00:00Z`,
  labels: [],
  comments: [],
}));

/** A merged pull request, which the fake `gh issue view` returns for its number as `gh` does. */
export const MERGED_PULL_REQUEST = {
  ...CLOSED_ISSUES[0],
  number: 23,
  title: 'Merged pull request 23',
  url: 'https://github.com/owner/repo/pull/23',
  state: 'MERGED',
};

/**
 * A closed child whose parent is #10 of `owner/other`, which shares its number with an open issue of this repository,
 * and that parent, whose one child is closed. The fake `gh issue view` returns the parent only by its URL.
 */
export const CROSS_REPOSITORY_ISSUES = {
  child: {
    ...CLOSED_ISSUES[0],
    number: 22,
    title: 'Closed ticket 22',
    url: 'https://github.com/owner/repo/issues/22',
    parent: { id: 'I_10', number: 10, state: 'OPEN', title: 'Other umbrella', url: OTHER_PARENT_URL },
  },
  parent: {
    ...CLOSED_ISSUES[0],
    number: 10,
    title: 'Other umbrella',
    body: '- [ ] Every child is closed',
    url: OTHER_PARENT_URL,
    state: 'OPEN',
    closedAt: null,
    subIssuesSummary: { completed: 1, percentCompleted: 100, total: 1 },
  },
};

/** The open issues that the fake `gh issue list` returns. */
export const ISSUES = [
  {
    number: 10,
    title: 'Old agents ticket',
    body: 'Body',
    url: 'https://github.com/owner/repo/issues/10',
    ...NO_RELATIONS,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    labels: [{ name: 'scope:agents' }],
    comments: [
      {
        author: { login: 'owner' },
        body: renderMarker({ run: 'cal', decision: 'keep' }),
        createdAt: '2026-01-15T00:00:00Z',
      },
    ],
  },
  {
    number: 11,
    title: 'Blocked ticket',
    body: 'Body',
    url: 'https://github.com/owner/repo/issues/11',
    ...NO_RELATIONS,
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    labels: [{ name: 'blocked' }],
    comments: [],
  },
  {
    number: 12,
    title: 'Unscoped ticket',
    body: 'Body',
    url: 'https://github.com/owner/repo/issues/12',
    ...NO_RELATIONS,
    createdAt: '2026-01-03T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
    labels: [],
    comments: [],
  },
];

export const NOW = new Date('2026-10-01T12:00:00Z');

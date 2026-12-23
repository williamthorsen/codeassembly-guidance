import { describe, expect, it } from 'vitest';

import { buildIssue, buildIssueRef, buildIssueUrl } from '../../test-utils/build-issue.ts';
import {
  extractUncheckedCriteria,
  formatIssueRef,
  type ParentSummary,
  readParentStatus,
  shouldOfferParentClose,
} from '../parent-status.ts';
import type { Issue } from '../types.ts';

const PARENT_BODY = [
  '## Acceptance criteria',
  '',
  '- [x] The schema is documented.',
  '- [ ] Every child is closed',
  '  - [ ] The migration guide is published.',
  '* [ ] Nothing else regresses',
].join('\n');

describe(extractUncheckedCriteria, () => {
  it('lists the unchecked items at any indentation, without the children criterion', () => {
    expect(extractUncheckedCriteria(PARENT_BODY)).toStrictEqual([
      'The migration guide is published.',
      'Nothing else regresses',
    ]);
  });

  it('drops the children criterion whatever its case and trailing period', () => {
    expect(extractUncheckedCriteria('- [ ] every child is closed.')).toStrictEqual([]);
  });
});

describe(formatIssueRef, () => {
  const child = 'https://github.com/owner/repo/issues/20';

  it('writes an issue of the same repository as #{n}, whatever the case of its owner', () => {
    expect(formatIssueRef('https://github.com/Owner/Repo/issues/30', child)).toBe('#30');
  });

  it('writes an issue of another repository on the same host as {owner}/{name}#{n}', () => {
    expect(formatIssueRef('https://github.com/Owner/other/issues/74', child)).toBe('Owner/other#74');
  });

  it('keeps the URL of an issue on another host, or of a URL that it cannot read', () => {
    expect(formatIssueRef('https://ghe.example.com/owner/repo/issues/30', child)).toBe(
      'https://ghe.example.com/owner/repo/issues/30',
    );
    expect(formatIssueRef('https://github.com/owner/repo/pull/30', child)).toBe(
      'https://github.com/owner/repo/pull/30',
    );
  });
});

describe(shouldOfferParentClose, () => {
  const parent: ParentSummary = {
    childRef: '#20',
    completed: 3,
    number: 30,
    ref: '#30',
    state: 'open',
    title: 'Umbrella',
    total: 3,
    uncheckedCriteria: [],
    url: buildIssueUrl(30),
  };

  it('offers when the closed ticket was the last open child of an open parent', () => {
    expect(shouldOfferParentClose('closed', parent)).toBe(true);
  });

  it('does not offer while a child is open, the ticket is open, or the parent is closed or childless', () => {
    expect(shouldOfferParentClose('closed', { ...parent, completed: 2 })).toBe(false);
    expect(shouldOfferParentClose('open', parent)).toBe(false);
    expect(shouldOfferParentClose('closed', { ...parent, state: 'closed' })).toBe(false);
    expect(shouldOfferParentClose('closed', { ...parent, completed: 0, total: 0 })).toBe(false);
  });
});

describe(readParentStatus, () => {
  it('reads the ticket and its parent and offers to close the parent', async () => {
    const fetchIssue = buildFetch([
      buildIssue({ number: 20, state: 'closed', parent: buildIssueRef(30) }),
      buildIssue({ number: 30, title: 'Umbrella', body: PARENT_BODY, subIssues: { completed: 3, total: 3 } }),
    ]);

    await expect(readParentStatus(fetchIssue, 20, noSleep)).resolves.toStrictEqual({
      offer: true,
      parent: {
        childRef: '#20',
        completed: 3,
        number: 30,
        ref: '#30',
        state: 'open',
        title: 'Umbrella',
        total: 3,
        uncheckedCriteria: ['The migration guide is published.', 'Nothing else regresses'],
        url: buildIssueUrl(30),
      },
      ticket: 20,
      ticketState: 'closed',
    });
  });

  it("reads a parent in another repository there, not the namesake in the ticket's repository", async () => {
    const parentUrl = buildIssueUrl(30, 'owner/other');
    const fetchIssue = buildFetch([
      buildIssue({ number: 20, state: 'closed', parent: buildIssueRef(30, 'owner/other') }),
      buildIssue({ number: 30, title: 'Namesake', subIssues: { completed: 0, total: 2 } }),
      buildIssue({ number: 30, url: parentUrl, title: 'Umbrella', subIssues: { completed: 1, total: 1 } }),
    ]);

    await expect(readParentStatus(fetchIssue, 20, noSleep)).resolves.toMatchObject({
      offer: true,
      parent: { childRef: 'owner/repo#20', number: 30, ref: 'owner/other#30', title: 'Umbrella', url: parentUrl },
    });
  });

  it('reports a ticket without a parent without offering', async () => {
    const fetchIssue = buildFetch([buildIssue({ number: 20, state: 'closed' })]);

    await expect(readParentStatus(fetchIssue, 20, noSleep)).resolves.toStrictEqual({
      offer: false,
      parent: null,
      ticket: 20,
      ticketState: 'closed',
    });
  });

  it('reads an open ticket again until it reads as closed', async () => {
    const states: Array<Issue['state']> = ['open', 'closed'];
    const pauses: number[] = [];
    const fetchIssue = buildChildFetch(() => ({ state: states.shift() ?? 'closed' }));

    const status = await readParentStatus(fetchIssue, 20, (milliseconds) => {
      pauses.push(milliseconds);
      return Promise.resolve();
    });

    expect(status).toMatchObject({ offer: true, ticketState: 'closed' });
    expect(pauses).toStrictEqual([2000]);
  });

  it('stops after three reads of a ticket that stays open, without offering', async () => {
    let reads = 0;
    const fetchIssue = buildChildFetch(() => {
      reads++;
      return {};
    });

    await expect(readParentStatus(fetchIssue, 20, noSleep)).resolves.toMatchObject({
      offer: false,
      ticketState: 'open',
    });
    expect(reads).toBe(3);
  });
});

// region | Helpers

/**
 * Builds a fetcher that returns the issue of `issues` with the requested URL, or with the requested number in
 * `owner/repo`.
 */
function buildFetch(issues: readonly Issue[]): (issue: number | string) => Promise<Issue> {
  return (requested) => {
    const url = typeof requested === 'number' ? buildIssueUrl(requested) : requested;
    const issue = issues.find((candidate) => candidate.url === url);
    return issue === undefined ? Promise.reject(new Error(`fixture does not have ${url}`)) : Promise.resolve(issue);
  };
}

/**
 * Builds a fetcher for child #20 of parent #30, whose one child is closed; each read of #20 applies the overrides that
 * `readChild` returns.
 */
function buildChildFetch(readChild: () => Partial<Issue>): (issue: number | string) => Promise<Issue> {
  return (issue) =>
    Promise.resolve(
      buildIssue(
        issue === 20
          ? { number: 20, parent: buildIssueRef(30), ...readChild() }
          : { number: 30, subIssues: { completed: 1, total: 1 } },
      ),
    );
}

/** Resolves at once, in place of the pause between reads. */
function noSleep(): Promise<void> {
  return Promise.resolve();
}

// endregion | Helpers

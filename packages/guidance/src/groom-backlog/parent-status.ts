/** Decides whether a merge closed the last open child of an open parent, which `merge-pr` then offers to close. */
import type { Issue } from './types.ts';

/** How many times the ticket is read while it still reads as open. */
const TICKET_READS = 3;

/** The pause between reads of a ticket that still reads as open, in milliseconds. */
const TICKET_READ_INTERVAL_MS = 2000;

/** The parent of the merged ticket, with its children's counts and its unchecked criteria. */
export interface ParentSummary {
  /** The merged ticket's reference as written in the parent's repository. */
  childRef: string;
  completed: number;
  number: number;
  /** The parent's reference as written in the merged ticket's repository. */
  ref: string;
  state: Issue['state'];
  title: string;
  total: number;
  uncheckedCriteria: string[];
  url: string;
}

/** The merged ticket's state, its parent, and whether to offer to close the parent. */
export interface ParentStatus {
  offer: boolean;
  parent: ParentSummary | null;
  ticket: number;
  ticketState: Issue['state'];
}

/**
 * Reads ticket `ticket` and its parent, which `fetchIssue` reads by URL because it can be in another repository.
 * GitHub closes a ticket a moment after the merge that closes it, so a ticket that reads as open is read again,
 * `TICKET_READS` times in all.
 */
export async function readParentStatus(
  fetchIssue: (issue: number | string) => Promise<Issue>,
  ticket: number,
  sleep: (milliseconds: number) => Promise<void> = waitFor,
): Promise<ParentStatus> {
  let child = await fetchIssue(ticket);
  for (let read = 1; read < TICKET_READS && child.state === 'open'; read++) {
    await sleep(TICKET_READ_INTERVAL_MS);
    child = await fetchIssue(ticket);
  }
  if (child.parent === null) return { offer: false, parent: null, ticket, ticketState: child.state };

  const parentIssue = await fetchIssue(child.parent.url);
  const parent: ParentSummary = {
    childRef: formatIssueRef(child.url, parentIssue.url),
    completed: parentIssue.subIssues.completed,
    number: parentIssue.number,
    ref: formatIssueRef(parentIssue.url, child.url),
    state: parentIssue.state,
    title: parentIssue.title,
    total: parentIssue.subIssues.total,
    uncheckedCriteria: extractUncheckedCriteria(parentIssue.body),
    url: parentIssue.url,
  };
  return { offer: shouldOfferParentClose(child.state, parent), parent, ticket, ticketState: child.state };
}

/** Returns the text of each unchecked `- [ ]` item in `body`, except the umbrella's "Every child is closed" criterion. */
export function extractUncheckedCriteria(body: string): string[] {
  return extractUncheckedItems(body).filter((text) => !isChildCriterion(text));
}

/** Returns the text of each unchecked `- [ ]` item in `body`. */
export function extractUncheckedItems(body: string): string[] {
  return body.split('\n').flatMap((line) => /^\s*[-*] \[ \] (.+?)\s*$/.exec(line)?.[1] ?? []);
}

/**
 * Returns the reference to the issue at `url` as written in the repository of the issue at `fromUrl`: `#{n}` in the
 * same repository, `{owner}/{name}#{n}` in another on the same host, and `url` itself otherwise.
 */
export function formatIssueRef(url: string, fromUrl: string): string {
  const target = parseIssueUrl(url);
  const origin = parseIssueUrl(fromUrl);
  if (target === undefined || origin === undefined || target.host !== origin.host) return url;
  const isSameRepository = target.repository.toLowerCase() === origin.repository.toLowerCase();
  return isSameRepository ? `#${target.number}` : `${target.repository}#${target.number}`;
}

/** Returns whether a criterion's text is the umbrella's "Every child is closed". */
export function isChildCriterion(text: string): boolean {
  return /^every child is closed\.?$/i.test(text);
}

/** Returns whether the closed ticket was the last open child of an open parent. */
export function shouldOfferParentClose(ticketState: Issue['state'], parent: ParentSummary): boolean {
  return ticketState === 'closed' && parent.state === 'open' && parent.total > 0 && parent.completed === parent.total;
}

// region | Helpers

/** Splits an issue URL of the form `https://{host}/{owner}/{name}/issues/{n}`, or returns `undefined`. */
function parseIssueUrl(url: string): { host: string; number: string; repository: string } | undefined {
  const match = /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(url);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined) return undefined;
  return { host: match[1].toLowerCase(), number: match[3], repository: match[2] };
}

/** Resolves after `milliseconds`. */
async function waitFor(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// endregion | Helpers

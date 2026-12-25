/** Finds the tickets' open blockers and the judged dependencies that a tracker can record as proposals. */

import type { GhRunner } from '../shared/gh.ts';
import { type Entry, readGithubEntry, readRepositoryKey } from './entries.ts';
import { type FetchedTicket, fetchTicket, fetchVisibility, type GithubTicket } from './fetch.ts';
import type { Described, Proposal } from './listing-types.ts';
import type { Edge } from './order.ts';
import { buildId, type JudgedEdge } from './request.ts';

/**
 * Fetches each open native blocker of an open named ticket that is not named itself, in order of discovery, adds it to
 * `fetchedById`, and returns the ids of those to list: every one that does not have sub-issues.
 */
export async function addOpenBlockers(gh: GhRunner, fetchedById: Map<string, FetchedTicket>): Promise<string[]> {
  const found = new Map<string, GithubTicket>();
  for (const ticket of fetchedById.values()) {
    if (!ticket.open || ticket.hasSubIssues) {
      continue;
    }
    for (const blocker of ticket.blockers) {
      if (blocker.open && !fetchedById.has(buildId(blocker))) {
        found.set(buildId(blocker), blocker);
      }
    }
  }

  const ids = found.keys().toArray();
  const fetched = await Promise.all(found.values().map((blocker) => fetchTicket(gh, blocker)));
  for (const [index, ticket] of fetched.entries()) {
    fetchedById.set(ids[index] ?? buildId(ticket), ticket);
  }
  return ids.filter((id) => fetchedById.get(id)?.hasSubIssues === false);
}

/** Builds the proposal to record a recordable judged edge, or returns `undefined` when a side lacks what it needs. */
export function buildProposal(
  edge: JudgedEdge,
  entries: ReadonlyMap<string, Entry>,
  describe: (id: string) => Described,
): Proposal | undefined {
  const blocked = entries.get(edge.blocked);
  const blocker = entries.get(edge.blocker);
  if (blocked === undefined || blocker === undefined) {
    return undefined;
  }
  const common = { blocked: describe(edge.blocked).ref, blocker: describe(edge.blocker).ref, reason: edge.reason };
  if ('external' in blocked || 'external' in blocker) {
    return { ...common, blockedKey: edge.blocked, blockerKey: edge.blocker, tracker: 'jira' };
  }
  return {
    ...common,
    blockerUrl: `https://github.com/${blocker.repository}/issues/${blocker.number}`,
    number: blocked.number,
    repository: blocked.repository,
    tracker: 'github',
  };
}

/** Returns the ids of the open tickets that block `id`, each once, in the order of `edges`. */
export function findOpenBlockers(id: string, edges: readonly Edge[], entries: ReadonlyMap<string, Entry>): string[] {
  const blockers = edges
    .filter((edge) => edge.blocked === id && edge.blocker !== id && entries.get(edge.blocker)?.open === true)
    .map((edge) => edge.blocker);
  return [...new Set(blockers)];
}

/**
 * Returns the edges that the tracker can record: between two GitHub tickets whose visibility `gh` reports, unless the
 * blocked ticket is public and its blocker is not, and between two `--jira` work items. A failed visibility read makes
 * an edge unrecordable, so that a native link never names a private repository on a public issue.
 */
export async function findRecordableEdges(
  gh: GhRunner,
  edges: readonly JudgedEdge[],
  entries: ReadonlyMap<string, Entry>,
  jira: ReadonlySet<string>,
): Promise<Set<JudgedEdge>> {
  const githubEdges: Array<{ blocked: GithubTicket; blocker: GithubTicket; edge: JudgedEdge }> = [];
  for (const edge of edges) {
    const blocked = readGithubEntry(edge.blocked, entries);
    const blocker = readGithubEntry(edge.blocker, entries);
    if (blocked !== undefined && blocker !== undefined) {
      githubEdges.push({ blocked, blocker, edge });
    }
  }

  const repositories = new Set(githubEdges.flatMap(({ blocked, blocker }) => [blocked, blocker].map(readRepositoryKey)))
    .values()
    .toArray();
  const visibilities = await Promise.all(repositories.map((repository) => fetchVisibility(gh, repository)));
  const visibilityOf = new Map(repositories.map((repository, index) => [repository, visibilities[index]]));

  const recordable = new Set<JudgedEdge>();
  for (const { blocked, blocker, edge } of githubEdges) {
    const blockedVisibility = visibilityOf.get(readRepositoryKey(blocked));
    const blockerVisibility = visibilityOf.get(readRepositoryKey(blocker));
    if (
      blockedVisibility !== undefined &&
      blockerVisibility !== undefined &&
      (blockedVisibility !== 'PUBLIC' || blockerVisibility === 'PUBLIC')
    ) {
      recordable.add(edge);
    }
  }
  for (const edge of edges) {
    if (jira.has(edge.blocked) && jira.has(edge.blocker)) {
      recordable.add(edge);
    }
  }
  return recordable;
}

/** Reports whether two edges join the same tickets in the same direction. */
export function isSameEdge(one: Edge, other: Edge): boolean {
  return one.blocked === other.blocked && one.blocker === other.blocker;
}

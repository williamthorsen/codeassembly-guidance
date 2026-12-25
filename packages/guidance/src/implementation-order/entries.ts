/** Reads the tickets that the arguments name, GitHub tickets and tickets outside GitHub, and their repositories. */

import type { GithubTicket } from './fetch.ts';
import type { Described } from './listing-types.ts';

/** Describes the ticket with the given id; an id without a record describes itself. */
export function describeEntry(
  id: string,
  entries: ReadonlyMap<string, Entry>,
  prefixes: ReadonlyMap<string, string>,
): Described {
  const entry = entries.get(id);
  if (entry === undefined) {
    return { label: id, number: null, prefix: null, ref: id, repository: null, title: '' };
  }
  if ('external' in entry) {
    const prefix =
      entry.repository === null ? null : (prefixes.get(entry.repository) ?? entry.repository.toLowerCase());
    const label = prefix === null ? id : `${prefix}.${id}`;
    return { label, number: null, prefix, ref: id, repository: entry.repository, title: entry.title };
  }
  const prefix = prefixes.get(entry.repository) ?? entry.repository.toLowerCase();
  return {
    label: `${prefix}.${entry.number}`,
    number: entry.number,
    prefix,
    ref: `${entry.repository}#${entry.number}`,
    repository: entry.repository,
    title: entry.title,
  };
}

export type Entry = ExternalTicket | GithubTicket;

/** A ticket outside GitHub, which the caller describes. */
export interface ExternalTicket {
  external: true;
  key: string;
  open: true;
  repository: string | null;
  title: string;
}

/** Reports whether two tickets are in different repositories; a ticket that does not name one is in none. */
export function isCrossRepository(one: string | null, other: string | null): boolean {
  return one !== null && other !== null && one.toLowerCase() !== other.toLowerCase();
}

/**
 * Resolves a bare `NAME` to the `OWNER/NAME` of the GitHub tickets in that repository, when they name exactly one
 * owner, so that it takes their prefix; returns any other repository unchanged.
 */
export function qualifyRepository(repository: string, entries: ReadonlyMap<string, Entry>): string {
  if (repository.includes('/')) {
    return repository;
  }
  const matches = entries
    .values()
    .filter(
      (entry): entry is GithubTicket =>
        !('external' in entry) && entry.repository.toLowerCase().split('/', 2)[1] === repository.toLowerCase(),
    )
    .map((entry) => entry.repository)
    .toArray();
  const owners = new Set(matches.map((match) => match.toLowerCase()));
  return owners.size === 1 ? (matches[0] ?? repository) : repository;
}

/** Returns the GitHub ticket with the given id, or `undefined` when the id names a ticket outside GitHub or none. */
export function readGithubEntry(id: string, entries: ReadonlyMap<string, Entry>): GithubTicket | undefined {
  const entry = entries.get(id);
  return entry === undefined || 'external' in entry ? undefined : entry;
}

/** Returns the `owner/repo` of a ticket, or `undefined` when it does not name one. */
export function readRepository(entry: Entry | undefined): string | undefined {
  return entry?.repository ?? undefined;
}

/** Returns the key under which a GitHub ticket's repository is read once, whatever its case. */
export function readRepositoryKey(ticket: GithubTicket): string {
  return ticket.repository.toLowerCase();
}

/* eslint n/no-process-exit: off -- CLI entry point: The process must exit non-zero on failure, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
// CLI entry point for the implementation-order helper: reads the named tickets and their blockers, and prints them
// as JSON in implementation order, as a flat list with a stage per ticket and the judged dependencies to record.

import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type GhRunner, runGh } from '../shared/gh.ts';
import { type FetchedTicket, fetchTicket, fetchVisibility, type GithubTicket, parseTicketRef } from './fetch.ts';
import { type Edge, orderTickets } from './order.ts';
import { derivePrefixes } from './prefix.ts';
import { buildId, type JudgedEdge, parseRequest } from './request.ts';

/** An open blocker that the tracker records for a ticket. */
export interface ListedBlocker {
  /** Whether the blocker and the blocked ticket are in different repositories. */
  crossRepository: boolean;
  label: string;
  number: number | null;
  prefix: string | null;
  ref: string;
  repository: string | null;
}

/** An annotation line under a ticket: `lead`, then `text` shortened to `budget` characters. */
export type ListedNote = NoteLine &
  (
    | { kind: 'priority' }
    | { kind: 'recorded-edge'; label: string; ref: string }
    | { kind: 'unrecorded-edge'; label: string; recordable: boolean; ref: string }
  );

/** One ticket of the list, with the lines that follow it. */
export interface ListedTicket {
  /** The line that names the recorded blockers that a `recorded-edge` note does not state, or null when none remain. */
  blockerLine: string | null;
  /** The open blockers that the tracker records, native or supplied as `--edge`, listed or not. */
  blockers: ListedBlocker[];
  /** The labels of the listed tickets in another repository that this ticket blocks, in list order. */
  crossRepositoryBlocked: string[];
  /** The characters left on the gate line once `gateLead` is counted. */
  gateBudget: number;
  /**
   * The start of the line that states a publish gate after this ticket; the caller adds the package and the tickets
   * that wait for its release.
   */
  gateLead: string;
  /** The ticket's name in the list: `prefix.N`, or a key outside GitHub, after `prefix.` when it names a repository. */
  label: string;
  /** The start of the ticket's line, up to the title: the stage and the label. */
  lead: string;
  notes: ListedNote[];
  number: number | null;
  prefix: string | null;
  ref: string;
  repository: string | null;
  /** The earliest wave in which the ticket can start; tickets with the same stage can proceed in parallel. */
  stage: number;
  title: string;
  /** The characters left for the title once the stage and the label are counted. */
  titleBudget: number;
}

/** The helper's output. */
export interface ImplementationOrder {
  /** The listed tickets that block each other, by `ref`. */
  cycle: string[];
  /** The lines that explain the list's marks, each within the line width; empty when the list uses none. */
  legend: string[];
  /** The named tickets that the list leaves out, in the order in which the arguments name them. */
  omitted: OmittedTicket[];
  /** The judged dependencies that the tracker can record and does not, in list order of the blocked ticket. */
  proposals: Proposal[];
  tickets: ListedTicket[];
}

/** A named ticket that the list leaves out: one that is closed, or an open umbrella, whose sub-issues do its work. */
export interface OmittedTicket {
  reason: 'closed' | 'umbrella';
  ref: string;
}

/** A judged dependency that the tracker can record as a native blocker, with what its command needs. */
export type Proposal = { blocked: string; blocker: string; reason: string } & (
  | { blockerUrl: string; number: number; repository: string; tracker: 'github' }
  | { blockedKey: string; blockerKey: string; tracker: 'jira' }
);

const PROGRAM = 'implementation-order';

/** The most characters that a ticket's line, one of its notes, or its gate line may have. */
const LINE_WIDTH = 60;

const NOTE_INDENT = '  ';

const PARALLEL_LEGEND = '[n] same n: can run in parallel';

const UNRECORDED_LEGEND = '🔗 not recorded on the tracker';

/**
 * Lists the tickets that `argv` names in implementation order, flat, with a stage per ticket. `--ticket OWNER/REPO#N`
 * names a GitHub ticket, `--external [REPOSITORY:]KEY=Title` a ticket outside GitHub, optionally in an `OWNER/NAME` or
 * `NAME` repository whose prefix it then takes, and `--jira KEY` declares such a ticket a Jira work item. `--edge
 * BLOCKER>BLOCKED` is a dependency that a tracker records and the helper cannot read, `--unrecorded-edge
 * BLOCKER>BLOCKED=reason` one that the caller judged, and `--reason REF=text` a listed ticket's priority reason.
 *
 * Tickets keep the order in which the arguments name them unless a blocker of any kind would follow the ticket that it
 * blocks. Each open native blocker of a named ticket is listed after the named tickets, unless it has sub-issues.
 * Closed tickets are left out, as tickets and as blockers. A named ticket that has sub-issues is left out of the
 * tickets but stays a blocker. A judged dependency that the tracker does not record is a proposal when the tracker
 * can hold it: between two GitHub tickets whose visibility `gh` reports, unless a public ticket would name a blocker
 * that is not public, and between two `--jira` work items.
 *
 * Throws on a malformed flag, an edge naming an unknown ticket, and a ticket that cannot be read.
 */
export async function listImplementationOrder(argv: readonly string[], gh: GhRunner): Promise<ImplementationOrder> {
  const request = parseRequest(argv);

  const fetchedById = new Map<string, FetchedTicket>();
  const fetched = await Promise.all(request.tickets.map((ticket) => fetchTicket(gh, ticket)));
  for (const [index, ticket] of fetched.entries()) {
    fetchedById.set(request.listedIds[index] ?? buildId(ticket), ticket);
  }
  const added = await addOpenBlockers(gh, fetchedById);

  const entries = new Map<string, Entry>();
  const recorded: Edge[] = [];
  for (const [id, ticket] of fetchedById) {
    for (const blocker of ticket.blockers) {
      recorded.push({ blocked: id, blocker: buildId(blocker) });
      entries.set(buildId(blocker), blocker);
    }
  }
  for (const [id, ticket] of fetchedById) {
    entries.set(id, ticket);
  }
  for (const external of request.externals) {
    entries.set(external.key, { external: true, open: true, ...external });
  }

  const supplied = [...request.edges, ...request.judgedEdges];
  const unlisted = new Set(supplied.map((edge) => edge.blocker).filter((id) => !entries.has(id)));
  for (const id of unlisted) {
    const ticket = parseTicketRef(id);
    if (ticket !== undefined) {
      entries.set(id, await fetchTicket(gh, ticket));
    }
  }
  for (const entry of entries.values()) {
    if ('external' in entry && entry.repository !== null) {
      entry.repository = qualifyRepository(entry.repository, entries);
    }
  }
  recorded.push(...request.edges);

  const listed = [...request.order, ...added];
  const umbrellas = new Set(listed.filter((id) => fetchedById.get(id)?.hasSubIssues === true));
  const active = listed.filter((id) => entries.get(id)?.open === true && !umbrellas.has(id));
  const edges = [...recorded, ...request.judgedEdges];
  const { cycle, ordered } = orderTickets(active, edges);

  const shown = new Set([...active, ...active.flatMap((id) => findOpenBlockers(id, edges, entries))]);
  const prefixes = derivePrefixes([...shown].flatMap((id) => readRepository(entries.get(id)) ?? []));
  const describe: (id: string) => Described = (id) => describeEntry(id, entries, prefixes);

  const judged = request.judgedEdges.filter(
    (edge) => active.includes(edge.blocked) && entries.get(edge.blocker)?.open === true,
  );
  const isRecorded: (edge: Edge) => boolean = (edge) => recorded.some((other) => isSameEdge(other, edge));
  const recordable = await findRecordableEdges(
    gh,
    judged.filter((edge) => !isRecorded(edge)),
    entries,
    request.jira,
  );

  const tickets = ordered.map(({ id, stage }) => {
    const ticket = describe(id);
    const lead = `[${stage}] ${ticket.label} `;
    const into = judged.filter((edge) => edge.blocked === id);
    const recordedNotes = into.filter(isRecorded);
    const blockerIds = findOpenBlockers(id, recorded, entries);
    const blockers = blockerIds.map((blocker) => {
      const { label, number, prefix, ref, repository } = describe(blocker);
      return {
        crossRepository: isCrossRepository(repository, ticket.repository),
        label,
        number,
        prefix,
        ref,
        repository,
      };
    });
    const unstated = blockers.filter((_blocker, index) =>
      recordedNotes.every((edge) => edge.blocker !== blockerIds[index]),
    );
    const notes: ListedNote[] = [
      ...recordedNotes.map((edge) => {
        const { label, ref } = describe(edge.blocker);
        return {
          kind: 'recorded-edge' as const,
          label,
          ref,
          ...buildNote(`${NOTE_INDENT}⛔ after ${label}: `, edge.reason),
        };
      }),
      ...into
        .filter((edge) => !isRecorded(edge))
        .map((edge) => {
          const { label, ref } = describe(edge.blocker);
          return {
            kind: 'unrecorded-edge' as const,
            label,
            recordable: recordable.has(edge),
            ref,
            ...buildNote(`${NOTE_INDENT}🔗 after ${label}: `, edge.reason),
          };
        }),
      ...request.reasons
        .filter((reason) => reason.id === id)
        .map((reason) => ({ kind: 'priority' as const, ...buildNote(`${NOTE_INDENT}💡 `, reason.text) })),
    ];
    const gateLead = `${NOTE_INDENT}📦 publish `;
    const crossRepositoryBlocked = ordered
      .filter((other) => findOpenBlockers(other.id, edges, entries).includes(id))
      .map((other) => describe(other.id))
      .filter((other) => isCrossRepository(other.repository, ticket.repository))
      .map(({ label }) => label);
    return {
      blockerLine:
        unstated.length === 0 ? null : `${NOTE_INDENT}⛔ after ${unstated.map(({ label }) => label).join(', ')}`,
      blockers,
      crossRepositoryBlocked,
      gateBudget: Math.max(0, LINE_WIDTH - gateLead.length),
      gateLead,
      label: ticket.label,
      lead,
      notes,
      number: ticket.number,
      prefix: ticket.prefix,
      ref: ticket.ref,
      repository: ticket.repository,
      stage,
      title: ticket.title,
      titleBudget: Math.max(0, LINE_WIDTH - lead.length),
    };
  });

  const stages = ordered.map(({ stage }) => stage);
  const hasUnrecorded = tickets.some(({ notes }) => notes.some(({ kind }) => kind === 'unrecorded-edge'));
  return {
    cycle: cycle.map((id) => describe(id).ref),
    legend: [
      ...(new Set(stages).size < stages.length ? [PARALLEL_LEGEND] : []),
      ...(hasUnrecorded ? [UNRECORDED_LEGEND] : []),
    ],
    omitted: listed
      .filter((id) => !active.includes(id))
      .map((id) => ({
        reason: entries.get(id)?.open === true ? 'umbrella' : 'closed',
        ref: describe(id).ref,
      })),
    proposals: ordered.flatMap(({ id }) =>
      judged
        .filter((edge) => edge.blocked === id && recordable.has(edge))
        .flatMap((edge) => buildProposal(edge, entries, describe) ?? []),
    ),
    tickets,
  };
}

/** Prints the implementation order of the tickets that the arguments name. */
async function main(): Promise<void> {
  try {
    const order = await listImplementationOrder(process.argv.slice(2), runGh);
    process.stdout.write(`${JSON.stringify(order)}\n`);
  } catch (error) {
    process.stderr.write(`${PROGRAM}: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, PROGRAM)) {
  await main();
}

// region | Helpers

/** A ticket outside GitHub, which the caller describes. */
interface ExternalTicket {
  external: true;
  key: string;
  open: true;
  repository: string | null;
  title: string;
}

type Entry = ExternalTicket | GithubTicket;

/** A ticket's identity as the output states it. */
type Described = Omit<ListedBlocker, 'crossRepository'> & { title: string };

/** The fixed start of a note, the text that follows it, and the characters left for that text. */
interface NoteLine {
  budget: number;
  lead: string;
  text: string;
}

/**
 * Fetches each open native blocker of an open named ticket that is not named itself, in order of discovery, adds it to
 * `fetchedById`, and returns the ids of those to list: every one that does not have sub-issues.
 */
async function addOpenBlockers(gh: GhRunner, fetchedById: Map<string, FetchedTicket>): Promise<string[]> {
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

/** Builds a note that starts with `lead`, leaving `text` the rest of the line width. */
function buildNote(lead: string, text: string): NoteLine {
  return { budget: Math.max(0, LINE_WIDTH - lead.length), lead, text };
}

/** Builds the proposal to record a recordable judged edge, or returns `undefined` when a side lacks what it needs. */
function buildProposal(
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

/** Describes the ticket with the given id; an id without a record describes itself. */
function describeEntry(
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

/** Returns the ids of the open tickets that block `id`, each once, in the order of `edges`. */
function findOpenBlockers(id: string, edges: readonly Edge[], entries: ReadonlyMap<string, Entry>): string[] {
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
async function findRecordableEdges(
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

/** Reports whether two tickets are in different repositories; a ticket that does not name one is in none. */
function isCrossRepository(one: string | null, other: string | null): boolean {
  return one !== null && other !== null && one.toLowerCase() !== other.toLowerCase();
}

/** Reports whether two edges join the same tickets in the same direction. */
function isSameEdge(one: Edge, other: Edge): boolean {
  return one.blocked === other.blocked && one.blocker === other.blocker;
}

/**
 * Resolves a bare `NAME` to the `OWNER/NAME` of the GitHub tickets in that repository, when they name exactly one
 * owner, so that it takes their prefix; returns any other repository unchanged.
 */
function qualifyRepository(repository: string, entries: ReadonlyMap<string, Entry>): string {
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

/** Returns the `owner/repo` of a ticket, or `undefined` when it does not name one. */
function readRepository(entry: Entry | undefined): string | undefined {
  return entry?.repository ?? undefined;
}

/** Returns the GitHub ticket with the given id, or `undefined` when the id names a ticket outside GitHub or none. */
function readGithubEntry(id: string, entries: ReadonlyMap<string, Entry>): GithubTicket | undefined {
  const entry = entries.get(id);
  return entry === undefined || 'external' in entry ? undefined : entry;
}

/** Returns the key under which a GitHub ticket's repository is read once, whatever its case. */
function readRepositoryKey(ticket: GithubTicket): string {
  return ticket.repository.toLowerCase();
}

// endregion | Helpers

/* eslint n/no-process-exit: off -- CLI entry point: The process must exit non-zero on failure, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
// CLI entry point for the implementation-order helper: reads the named tickets and their blockers, and prints them
// as JSON in implementation order, as a flat list with a stage per ticket and the judged dependencies to record.

import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { type GhRunner, runGh } from '../shared/gh.ts';
import { addOpenBlockers, buildProposal, findOpenBlockers, findRecordableEdges, isSameEdge } from './edges.ts';
import { describeEntry, type Entry, isCrossRepository, qualifyRepository, readRepository } from './entries.ts';
import { type FetchedTicket, fetchTicket, parseTicketRef } from './fetch.ts';
import type { Described, ImplementationOrder, ListedNote, NoteLine } from './listing-types.ts';
import { type Edge, orderTickets } from './order.ts';
import { derivePrefixes } from './prefix.ts';
import { buildId, parseRequest } from './request.ts';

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

/** Builds a note that starts with `lead`, leaving `text` the rest of the line width. */
function buildNote(lead: string, text: string): NoteLine {
  return { budget: Math.max(0, LINE_WIDTH - lead.length), lead, text };
}

// endregion | Helpers

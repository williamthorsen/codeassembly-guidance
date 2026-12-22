import { scanFlags } from '../lib/parse-flags.ts';
import { parseTicketRef } from './fetch.ts';
import type { Edge } from './order.ts';

/** A ticket outside GitHub as its `--external` declares it. */
export interface ExternalDeclaration {
  key: string;
  repository: string | null;
  title: string;
}

/** A dependency that the caller judged, with the reason that its note states. */
export interface JudgedEdge extends Edge {
  reason: string;
}

/** What the arguments ask for, with every ticket named by its id. */
export interface Request {
  edges: Edge[];
  externals: ExternalDeclaration[];
  /** The `--external` keys that name Jira work items. */
  jira: Set<string>;
  judgedEdges: JudgedEdge[];
  /** The ids of `tickets`, index for index. */
  listedIds: string[];
  /** The ids of the GitHub tickets and the external tickets, in the order in which the arguments name them. */
  order: string[];
  reasons: Array<{ id: string; text: string }>;
  tickets: Array<{ number: number; repository: string }>;
}

/** The repository that an `--external` may name: `NAME` or `OWNER/NAME`. */
const REPOSITORY_PATTERN = /^[^\s/:]+(?:\/[^\s/:]+)?$/;

/** Builds the id under which a GitHub ticket is known, which ignores the case of the repository. */
export function buildId(ticket: { number: number; repository: string }): string {
  return `${ticket.repository.toLowerCase()}#${ticket.number}`;
}

/** Parses the arguments into the tickets, the external tickets, the edges, the Jira keys, and the priority reasons. */
export function parseRequest(argv: readonly string[]): Request {
  const { flags, positionals } = scanFlags(argv, [
    { name: 'edge', takesValue: true },
    { name: 'external', takesValue: true },
    { name: 'jira', takesValue: true },
    { name: 'reason', takesValue: true },
    { name: 'ticket', takesValue: true },
    { name: 'unrecorded-edge', takesValue: true },
  ]);
  if (positionals.length > 0) {
    throw new Error(`unexpected argument: ${positionals.join(' ')}`);
  }

  const request: Request = {
    edges: [],
    externals: [],
    jira: new Set(),
    judgedEdges: [],
    listedIds: [],
    order: [],
    reasons: [],
    tickets: [],
  };
  for (const { name, value } of flags) {
    const text = value?.trim() ?? '';
    if (name === 'ticket') {
      addTicket(text, request);
    } else if (name === 'external') {
      addExternal(text, request);
    }
  }

  // These are parsed last, because each may name an external ticket that a later flag declares.
  for (const { name, value } of flags) {
    const text = value?.trim() ?? '';
    switch (name) {
      case 'edge':
        request.edges.push(parseEdge(text, request, name));
        break;
      case 'jira':
        addJira(text, request);
        break;
      case 'reason':
        addReason(text, request);
        break;
      case 'unrecorded-edge':
        addJudgedEdge(text, request);
        break;
      default:
        break;
    }
  }
  return request;
}

// region | Helpers

/** Adds the ticket outside GitHub that `[REPOSITORY:]KEY=Title` declares. */
function addExternal(text: string, request: Request): void {
  const separator = text.indexOf('=');
  const declaration = text.slice(0, Math.max(0, separator));
  const colon = declaration.lastIndexOf(':');
  const repository = colon === -1 ? null : declaration.slice(0, colon).trim();
  const key = declaration.slice(colon + 1).trim();
  const title = text.slice(separator + 1).trim();
  if (
    key === '' ||
    title === '' ||
    key.includes('>') ||
    parseTicketRef(key) !== undefined ||
    (repository !== null && !REPOSITORY_PATTERN.test(repository))
  ) {
    throw new Error(
      `--external takes [REPOSITORY:]KEY=Title, with an OWNER/NAME or NAME repository and a key that contains neither > nor =; got ${text}`,
    );
  }
  if (request.order.includes(key)) {
    throw new Error(`--external names ${key} twice`);
  }
  request.externals.push({ key, repository, title });
  request.order.push(key);
}

/** Declares the external ticket `KEY` a Jira work item. */
function addJira(text: string, request: Request): void {
  if (request.externals.every((external) => external.key !== text)) {
    throw new Error(`--jira takes a key that an --external declares; got ${text}`);
  }
  request.jira.add(text);
}

/** Adds the judged edge that `BLOCKER>BLOCKED=reason` states, split on the first `=`. */
function addJudgedEdge(text: string, request: Request): void {
  const separator = text.indexOf('=');
  const reason = text.slice(separator + 1).trim();
  if (separator === -1 || reason === '') {
    throw new Error(`--unrecorded-edge takes BLOCKER>BLOCKED=reason, with a reason; got ${text}`);
  }
  request.judgedEdges.push({ ...parseEdge(text.slice(0, separator), request, 'unrecorded-edge'), reason });
}

/** Adds the priority reason that `REF=text` states for a listed ticket, split on the first `=`. */
function addReason(text: string, request: Request): void {
  const separator = text.indexOf('=');
  const id = resolveEdgeSide(text.slice(0, Math.max(0, separator)).trim(), request);
  const reasonText = text.slice(separator + 1).trim();
  if (separator === -1 || id === undefined || !request.order.includes(id) || reasonText === '') {
    throw new Error(`--reason takes REF=text, with REF a listed OWNER/REPO#N or --external key; got ${text}`);
  }
  if (request.reasons.some((reason) => reason.id === id)) {
    throw new Error(`--reason names ${id} twice`);
  }
  request.reasons.push({ id, text: reasonText });
}

/** Adds the GitHub ticket that `OWNER/REPO#N` names, once. */
function addTicket(text: string, request: Request): void {
  const ticket = parseTicketRef(text);
  if (ticket === undefined) {
    throw new Error(`--ticket takes OWNER/REPO#N; got ${text}`);
  }
  if (request.order.includes(buildId(ticket))) {
    return;
  }

  request.tickets.push(ticket);
  request.listedIds.push(buildId(ticket));
  request.order.push(buildId(ticket));
}

/** Parses `BLOCKER>BLOCKED` into an edge between two ticket ids; throws when a side does not name a known ticket. */
function parseEdge(text: string, request: Request, flag: string): Edge {
  const separator = text.indexOf('>');
  const blocker = resolveEdgeSide(text.slice(0, Math.max(0, separator)).trim(), request);
  const blocked = resolveEdgeSide(text.slice(separator + 1).trim(), request);
  if (separator === -1 || blocker === undefined || blocked === undefined) {
    throw new Error(`--${flag} takes BLOCKER>BLOCKED, each OWNER/REPO#N or a declared --external key; got ${text}`);
  }
  if (!request.order.includes(blocked)) {
    throw new Error(`--${flag} names ${blocked} as blocked, but no --ticket or --external names it`);
  }
  return { blocked, blocker };
}

/** Resolves one side of an edge to a ticket id, or returns `undefined` when it names neither kind of ticket. */
function resolveEdgeSide(text: string, request: Request): string | undefined {
  const ticket = parseTicketRef(text);
  if (ticket !== undefined) {
    return buildId(ticket);
  }
  return request.externals.some((external) => external.key === text) ? text : undefined;
}

// endregion | Helpers

/**
 * Adapts one conversation object of Intercom's REST API to the conversation model: messages with a role, a time, and
 * plain text, and the people who wrote them, whose names and emails the redaction removes.
 */
import { z } from 'zod';

import type { MessageRole } from './conversation-schemas.ts';
import { toPlainText } from './plain-text.ts';

/** The most parts that Intercom's API returns for a conversation without paging; a conversation at it may be cut. */
export const PART_LIMIT = 500;

/**
 * A conversation read from the export, unredacted. Its text, IDs, and people never reach a written file as they
 * are.
 */
export interface AdaptedConversation {
  exportId: string;
  /** The start, in epoch seconds. */
  createdAt: number;
  /** The last change, in epoch seconds, which decides the copy kept of a conversation that appears more than once. */
  updatedAt: number;
  subject: string | null;
  messages: AdaptedMessage[];
  people: Person[];
  partCount: number;
  partCounts: PartCounts;
}

export interface AdaptedMessage {
  role: MessageRole;
  /** The time, in epoch seconds. */
  at: number;
  text: string;
}

/** A person who wrote in the conversation: a customer, or a staff member who is not a team. */
export interface Person {
  role: 'customer' | 'staff';
  name: string | null;
  email: string | null;
}

/**
 * The parts of a conversation by part type: each part, and the source message as `source`, counted once under `kept`
 * or `leftOut`. `unrecognisedAuthor` counts the parts among those left out whose author type has no role.
 */
export interface PartCounts {
  kept: Record<string, number>;
  leftOut: Record<string, number>;
  unrecognisedAuthor: number;
}

/** Returns the conversation of an export object, or `undefined` for an object that is not a conversation. */
export function adaptIntercomConversation(value: unknown): AdaptedConversation | undefined {
  const parsed = ConversationSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const conversation = parsed.data;
  const parts = conversation.conversation_parts?.conversation_parts ?? [];
  const partCounts: PartCounts = { kept: {}, leftOut: {}, unrecognisedAuthor: 0 };
  const messages: AdaptedMessage[] = [];
  const people: Person[] = [];
  const candidates = [
    {
      partType: SOURCE_PART_TYPE,
      body: conversation.source.body,
      at: conversation.created_at,
      author: conversation.source.author,
    },
    ...parts.map((part) => ({ partType: part.part_type, body: part.body, at: part.created_at, author: part.author })),
  ];
  for (const candidate of candidates) {
    const role = AUTHOR_ROLES.get(candidate.author.type);
    addPerson(people, candidate.author, role);
    const text = isNote(candidate.partType) ? '' : toPlainText(candidate.body ?? '');
    const key = toPartTypeKey(candidate.partType);
    if (text === '' || role === undefined) {
      increment(partCounts.leftOut, key);
      if (text !== '' && role === undefined) partCounts.unrecognisedAuthor += 1;
      continue;
    }
    increment(partCounts.kept, key);
    messages.push({ role, at: candidate.at, text });
  }
  const subject = toPlainText(conversation.source.subject ?? '');
  return {
    exportId: conversation.id,
    createdAt: conversation.created_at,
    updatedAt: conversation.updated_at ?? conversation.created_at,
    subject: subject === '' ? null : subject,
    messages,
    people,
    partCount: parts.length,
    partCounts,
  };
}

// region | Helpers

/** The role of each author type that has one; a message of another author type is left out. */
const AUTHOR_ROLES: ReadonlyMap<string, MessageRole> = new Map([
  ['admin', 'staff'],
  ['bot', 'automated'],
  ['contact', 'customer'],
  ['lead', 'customer'],
  ['team', 'staff'],
  ['user', 'customer'],
]);

const AuthorSchema = z.looseObject({
  type: z.string(),
  name: z.string().nullish(),
  email: z.string().nullish(),
});

/** The fields of Intercom's conversation object that the adapter reads; the object has many more. */
const ConversationSchema = z.looseObject({
  type: z.literal('conversation'),
  id: z.string(),
  created_at: z.number(),
  updated_at: z.number().nullish(),
  source: z.looseObject({
    subject: z.string().nullish(),
    body: z.string().nullish(),
    author: AuthorSchema,
  }),
  conversation_parts: z
    .looseObject({
      conversation_parts: z.array(
        z.looseObject({
          part_type: z.string(),
          body: z.string().nullish(),
          created_at: z.number(),
          author: AuthorSchema,
        }),
      ),
    })
    .nullish(),
});

/** The key under which the source message is counted among the part types. */
const SOURCE_PART_TYPE = 'source';

/** Adds an author to the people once, when the author is a customer or a staff member who is not a team. */
function addPerson(people: Person[], author: z.infer<typeof AuthorSchema>, role: MessageRole | undefined): void {
  if (role === undefined || role === 'automated' || author.type === 'team') return;
  const person: Person = { role, name: toPresent(author.name), email: toPresent(author.email) };
  if (person.name === null && person.email === null) return;
  const known = people.some((entry) => entry.name === person.name && entry.email === person.email);
  if (!known) people.push(person);
}

/** Adds one to the count of a key, which the export names and which may therefore be an inherited property's name. */
function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (Object.hasOwn(counts, key) ? (counts[key] ?? 0) : 0) + 1;
}

/** Returns whether a part type is a note: one that contains `note` as a word between underscores. */
function isNote(partType: string): boolean {
  return /(?:^|_)note(?:_|$)/.test(partType);
}

/** Returns a trimmed string, or null for a value that is absent or blank, which the export records for some authors. */
function toPresent(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/** Returns a part type as a count key, `other` for one that is not snake_case, so that a key never holds free text. */
function toPartTypeKey(partType: string): string {
  return /^[a-z_]+$/.test(partType) ? partType : 'other';
}

// endregion | Helpers

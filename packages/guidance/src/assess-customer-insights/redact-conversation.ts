/**
 * Redacts a conversation's subject and messages: each match of a personal-data class, each author's email, and each
 * person's name becomes a placeholder that names its class.
 */
import { CommandError } from '../assess-security/command-error.ts';
import {
  findClasses,
  findMatches,
  PERSONAL_DATA_CLASSES,
  type PersonalDataClass,
  type PersonalDataMatch,
} from '../assess-security/personal-data.ts';
import type { AdaptedConversation, AdaptedMessage, Person } from './intercom-conversations.ts';

/** The most characters of message text that a written conversation keeps. */
export const MAX_CONVERSATION_CHARS = 8000;

/** The replacements made, per class, and for names per the role of the person named. */
export type RedactionCounts = Record<PersonalDataClass, number> & { name: Record<Person['role'], number> };

export interface RedactedConversation {
  subject: string | null;
  messages: AdaptedMessage[];
  truncated: boolean;
  counts: RedactionCounts;
}

/**
 * Returns the conversation redacted, then cut at `MAX_CONVERSATION_CHARS` of message text. Refuses with
 * `redaction-incomplete` when a class still matches the redacted text.
 */
export function redactConversation(conversation: AdaptedConversation): RedactedConversation {
  const counts = buildEmptyRedactionCounts();
  const nameTerms = buildNameTerms(conversation.people);
  const emails = conversation.people.map((person) => person.email?.trim() ?? '').filter((email) => email !== '');
  function redact(text: string): string {
    return redactNames(redactEmails(redactClasses(text, counts), emails, counts), nameTerms, counts);
  }

  const subject = conversation.subject === null ? null : redact(conversation.subject);
  const redacted = conversation.messages.map((message) => ({ ...message, text: redact(message.text) }));
  for (const text of [subject ?? '', ...redacted.map((message) => message.text)]) {
    for (const line of text.split('\n')) {
      const [remaining] = findClasses(line, PERSONAL_DATA_CLASSES);
      if (remaining !== undefined) {
        throw new CommandError(
          'redaction-incomplete',
          `a redacted conversation still contains a match of ${remaining}`,
        );
      }
    }
  }
  const { messages, truncated } = truncateMessages(redacted);
  return { subject, messages, truncated, counts };
}

/** Returns redaction counts of zero, which the caller adds to. */
export function buildEmptyRedactionCounts(): RedactionCounts {
  return { email: 0, 'ip-address': 0, 'payment-card': 0, phone: 0, name: { customer: 0, staff: 0 } };
}

// region | Helpers

/** A term that redacts as `«name»`: a person's whole name or one of its words, and the role of that person. */
interface NameTerm {
  pattern: RegExp;
  role: Person['role'];
}

/** A placeholder that the redaction wrote, which a later step never matches inside. */
const PLACEHOLDER = /(«[a-z-]+»)/;

/** Returns a pattern that matches a term whole, case-insensitively, between positions without a letter or digit. */
function buildBoundedPattern(term: string): RegExp {
  const escaped = term
    .split(/\s+/)
    .map((word) => RegExp.escape(word))
    .join(String.raw`\s+`);
  return new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped}(?![\p{L}\p{N}])`, 'giu');
}

/**
 * Returns the name terms of the people, longest first so that a whole name is replaced before its words, each term
 * once, with the role of the first person who has it.
 */
function buildNameTerms(people: readonly Person[]): NameTerm[] {
  const roles = new Map<string, Person['role']>();
  for (const person of people) {
    const name = person.name?.trim() ?? '';
    if (name === '') continue;
    const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => (word.match(/\p{L}/gu) ?? []).length >= 3);
    for (const term of [name, ...words]) {
      const key = term.toLowerCase();
      if (!roles.has(key)) roles.set(key, person.role);
    }
  }
  return [...roles]
    .toSorted(([a], [b]) => b.length - a.length)
    .map(([term, role]) => ({ pattern: buildBoundedPattern(term), role }));
}

/** Returns overlapping spans merged, each merged span taking the class of the span that starts first. */
function mergeSpans(matches: readonly PersonalDataMatch[]): PersonalDataMatch[] {
  const ordered = matches.toSorted(
    (a, b) =>
      a.start - b.start || PERSONAL_DATA_CLASSES.indexOf(a.dataClass) - PERSONAL_DATA_CLASSES.indexOf(b.dataClass),
  );
  const merged: PersonalDataMatch[] = [];
  for (const match of ordered) {
    const last = merged.at(-1);
    if (last !== undefined && match.start < last.end) last.end = Math.max(last.end, match.end);
    else merged.push({ ...match });
  }
  return merged;
}

/**
 * Replaces each match of a personal-data class, line by line, counting each merged span once. A replacement can end a
 * digit run early and leave a match that the run hid, so each line is read again until it does not contain a match.
 */
function redactClasses(text: string, counts: RedactionCounts): string {
  return text
    .split('\n')
    .map((line) => {
      let result = line;
      let spans = mergeSpans(findMatches(result, PERSONAL_DATA_CLASSES));
      while (spans.length > 0) {
        for (const span of spans.toReversed()) {
          result = `${result.slice(0, span.start)}«${span.dataClass}»${result.slice(span.end)}`;
          counts[span.dataClass] += 1;
        }
        spans = mergeSpans(findMatches(result, PERSONAL_DATA_CLASSES));
      }
      return result;
    })
    .join('\n');
}

/** Replaces each author's email, outside the placeholders already written, counting each replacement. */
function redactEmails(text: string, emails: readonly string[], counts: RedactionCounts): string {
  let result = text;
  for (const email of emails) {
    result = replaceOutsidePlaceholders(result, buildBoundedPattern(email), () => {
      counts.email += 1;
      return '«email»';
    });
  }
  return result;
}

/** Replaces each name term, outside the placeholders already written, counting each replacement under its role. */
function redactNames(text: string, terms: readonly NameTerm[], counts: RedactionCounts): string {
  let result = text;
  for (const term of terms) {
    result = replaceOutsidePlaceholders(result, term.pattern, () => {
      counts.name[term.role] += 1;
      return '«name»';
    });
  }
  return result;
}

/** Applies a replacement to every part of a text that is not a placeholder. */
function replaceOutsidePlaceholders(text: string, pattern: RegExp, replace: () => string): string {
  return text
    .split(PLACEHOLDER)
    .map((part) => (PLACEHOLDER.test(part) ? part : part.replaceAll(pattern, () => replace())))
    .join('');
}

/**
 * Keeps the messages in order up to `MAX_CONVERSATION_CHARS` characters of text, cutting the message that crosses the
 * limit, without leaving part of a placeholder, and dropping the rest.
 */
function truncateMessages(messages: readonly AdaptedMessage[]): { messages: AdaptedMessage[]; truncated: boolean } {
  const kept: AdaptedMessage[] = [];
  let remaining = MAX_CONVERSATION_CHARS;
  for (const message of messages) {
    if (message.text.length <= remaining) {
      kept.push(message);
      remaining -= message.text.length;
      continue;
    }
    const cut = message.text
      .slice(0, remaining)
      .replace(/«[a-z-]*$/, '')
      .trim();
    if (cut !== '') kept.push({ ...message, text: cut });
    return { messages: kept, truncated: true };
  }
  return { messages: kept, truncated: false };
}

// endregion | Helpers

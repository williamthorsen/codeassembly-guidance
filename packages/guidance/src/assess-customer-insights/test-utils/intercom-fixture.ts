/** Builds synthetic Intercom conversation objects and exports, with invented people at `example.org`. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface FixtureAuthor {
  type: string;
  name?: string | null;
  email?: string | null;
}

export interface FixturePart {
  part_type: string;
  body: string | null;
  created_at: number;
  author: FixtureAuthor;
}

export const CUSTOMER: FixtureAuthor = { type: 'user', name: 'Marigold Quenby', email: 'marigold@example.org' };

export const STAFF: FixtureAuthor = { type: 'admin', name: 'Torvald Pemberly', email: 'torvald@example.org' };

export const BOT: FixtureAuthor = { type: 'bot', name: 'Helpbot', email: null };

/** Returns an Intercom conversation object whose source message the customer wrote, with any parts given. */
export function buildConversation(
  overrides: {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
    subject?: string;
    body?: string;
    author?: FixtureAuthor;
    parts?: FixturePart[];
  } = {},
): Record<string, unknown> {
  const createdAt = toEpoch(overrides.createdAt ?? '2026-03-10T09:00:00Z');
  return {
    type: 'conversation',
    id: overrides.id ?? '1001',
    created_at: createdAt,
    updated_at: toEpoch(overrides.updatedAt ?? overrides.createdAt ?? '2026-03-10T09:00:00Z'),
    source: {
      type: 'conversation',
      subject: overrides.subject ?? '',
      body: overrides.body ?? '<p>My invoice is wrong.</p>',
      author: overrides.author ?? CUSTOMER,
    },
    conversation_parts: { type: 'conversation_part.list', conversation_parts: overrides.parts ?? [] },
    tags: { tags: [{ name: 'billing' }] },
  };
}

/** Returns a conversation part written at a time given as an ISO date-time. */
export function buildPart(partType: string, author: FixtureAuthor, body: string | null, at: string): FixturePart {
  return { part_type: partType, body, created_at: toEpoch(at), author };
}

/** Writes each file of an export under `dir`, a value as JSON for a `.json` path and as lines for a `.jsonl` path. */
export function writeExport(dir: string, files: Record<string, unknown>): void {
  for (const [relative, value] of Object.entries(files)) {
    const file = path.join(dir, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    const content =
      relative.endsWith('.jsonl') && Array.isArray(value)
        ? value.map((entry) => JSON.stringify(entry)).join('\n')
        : JSON.stringify(value);
    writeFileSync(file, typeof value === 'string' ? value : `${content}\n`);
  }
}

/** Returns an ISO date-time as epoch seconds. */
export function toEpoch(isoDateTime: string): number {
  return Math.floor(Date.parse(isoDateTime) / 1000);
}

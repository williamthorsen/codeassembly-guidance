import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { decodeCopyField, type DumpEvent, parseDumpLines, readDump } from '../dump-reader.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/app-dump.sql');

describe(readDump, () => {
  it('reads the table definitions of a plain dump, in two schemas, with quoted identifiers', async () => {
    const events = await collect(readDump(FIXTURE, 'postgres-plain'));
    const tables = events.filter((event) => event.kind === 'table');

    expect(tables.map((event) => event.table)).toEqual([
      'public.users',
      'public.accounts',
      'public.memberships',
      'public.notes',
      'analytics.Events',
    ]);
    expect(tables[0]?.columns).toEqual([
      { name: 'id', type: 'uuid' },
      { name: 'email', type: 'character varying(255)' },
      { name: 'first_name', type: 'text' },
      { name: 'displayName', type: 'text' },
      { name: 'zip', type: 'text' },
      { name: 'birth_date', type: 'date' },
      { name: 'created_at', type: 'timestamp with time zone' },
      { name: 'tags', type: 'text[]' },
    ]);
  });

  it('reads primary and foreign keys from ALTER TABLE and from a table definition', async () => {
    const events = await collect(readDump(FIXTURE, 'postgres-plain'));

    expect(events.filter((event) => event.kind === 'primary-key')).toEqual([
      { kind: 'primary-key', table: 'analytics.Events', columns: ['id'] },
      { kind: 'primary-key', table: 'public.users', columns: ['id'] },
      { kind: 'primary-key', table: 'public.accounts', columns: ['id'] },
      { kind: 'primary-key', table: 'public.notes', columns: ['id'] },
    ]);
    expect(events.filter((event) => event.kind === 'foreign-key')).toEqual([
      fk('public.memberships', 'user_id', 'public.users'),
      fk('public.memberships', 'account_id', 'public.accounts'),
      fk('public.notes', 'user_id', 'public.users'),
      fk('analytics.Events', 'account_id', 'public.accounts'),
    ]);
  });

  it('reads COPY rows with escapes and nulls, and skips function bodies and quoted text', async () => {
    const events = await collect(readDump(FIXTURE, 'postgres-plain'));
    const rows = events.filter((event) => event.kind === 'row');

    expect(rows.filter((row) => row.table === 'public.users').map((row) => row.values[3])).toEqual([
      'Ada\tL',
      null,
      'Line\nbreak',
    ]);
    expect(rows.find((row) => row.table === 'public.notes' && row.values[0] === '2')?.values[2]).toBe(
      'SENTINEL-NOTE2 tab\there and backslash \\ and octal A and hex B',
    );
    expect(events.some((event) => event.kind === 'table' && event.table === 'public.fake')).toBe(false);
    expect(rows.filter((row) => row.table === 'public.events_2026')).toHaveLength(1);
    expect(events.find((event) => event.kind === 'copy' && event.table === 'analytics.Events')).toEqual({
      kind: 'copy',
      table: 'analytics.Events',
      columns: ['id', 'account_id', 'kind', 'contact', 'occurred_at'],
    });
  });

  it('refuses a dump file that does not exist', async () => {
    const missing = path.join(makeScratchDir('dump-reader-'), 'absent.sql');

    await expect(collect(readDump(missing, 'postgres-plain'))).rejects.toMatchObject({ code: 'missing-dump' });
  });
});

describe(parseDumpLines, () => {
  it('reads an inline column key and a table without a column list', async () => {
    const events = await collect(
      parseDumpLines([
        'CREATE TABLE t (',
        '    id integer PRIMARY KEY,',
        '    owner_id integer REFERENCES public.owners(key)',
        ');',
        'CREATE TABLE public.t_2026 PARTITION OF public.t FOR VALUES IN (2026);',
      ]),
    );

    expect(events).toEqual([
      {
        kind: 'table',
        table: 'public.t',
        columns: [
          { name: 'id', type: 'integer' },
          { name: 'owner_id', type: 'integer' },
        ],
      },
      { kind: 'primary-key', table: 'public.t', columns: ['id'] },
      {
        kind: 'foreign-key',
        table: 'public.t',
        column: 'owner_id',
        references: { table: 'public.owners', column: 'key' },
      },
    ]);
  });
});

describe(decodeCopyField, () => {
  it.each([
    [String.raw`\N`, null],
    ['plain', 'plain'],
    [String.raw`a\tb\nc\rd\\e`, 'a\tb\nc\rd\\e'],
    [String.raw`\b\f\v`, '\b\f\v'],
    [String.raw`\101\x41\q`, 'AAq'],
  ])('decodes %s', (field, expected) => {
    expect(decodeCopyField(field)).toBe(expected);
  });
});

// region | Helpers

/** Collects every event of a dump. */
async function collect(events: AsyncIterable<DumpEvent>): Promise<DumpEvent[]> {
  return Array.fromAsync(events);
}

/** Builds the foreign-key event of a column that references a table's `id`. */
function fk(table: string, column: string, referenced: string): DumpEvent {
  return { kind: 'foreign-key', table, column, references: { table: referenced, column: 'id' } };
}

// endregion | Helpers

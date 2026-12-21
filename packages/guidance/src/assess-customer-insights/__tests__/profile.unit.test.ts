import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ClassificationSchema, ProfileSchema } from '../dump-schemas.ts';
import { parseProtectedFields, writeProfile } from '../profile.ts';
import { readJsonFile } from '../run-files.ts';
import { makeRunDir, writeInputs } from '../test-utils/run-fixture.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/app-dump.sql');
const NOW = new Date('2026-12-20T12:00:00.000Z');
const SOURCE = `{ id: app-dump, kind: file, domain: application, name: App dump, access: "${FIXTURE}", format: postgres-plain }`;

describe(writeProfile, () => {
  it('profiles each table: row count, null rates, date ranges, and text lengths', async () => {
    const { runDir } = await profileFixture();
    const profile = readJsonFile(path.join(runDir, 'file/app-dump/profile.json'), ProfileSchema, 'missing');
    const users = profile.tables.find((table) => table.table === 'public.users');

    expect(profile.tables.map((table) => [table.table, table.rows, table.defined])).toEqual([
      ['public.users', 3, true],
      ['public.accounts', 3, true],
      ['public.memberships', 3, true],
      ['public.notes', 2, true],
      ['analytics.Events', 3, true],
      ['public.events_2026', 1, false],
    ]);
    expect(users?.columns.find((column) => column.column === 'created_at')).toEqual({
      column: 'created_at',
      type: 'timestamp with time zone',
      nullRate: 0,
      dateRange: { min: '2026-01-02T10:00:00.000Z', max: '2026-06-30T23:59:59.000Z' },
      lengths: null,
    });
    expect(users?.columns.find((column) => column.column === 'displayName')).toMatchObject({
      nullRate: 0.3333,
      lengths: { '0': 0, '1-10': 2, '11-50': 0, '51-100': 0, '101-500': 0, '500+': 0 },
    });
  });

  it('reads the date range of a precision-qualified timestamp column', async () => {
    const { runDir } = await profileFixture();
    const profile = readJsonFile(path.join(runDir, 'file/app-dump/profile.json'), ProfileSchema, 'missing');
    const accounts = profile.tables.find((table) => table.table === 'public.accounts');

    expect(accounts?.columns.find((column) => column.column === 'renewed_at')).toEqual({
      column: 'renewed_at',
      type: 'timestamp(3) without time zone',
      nullRate: 0.3333,
      dateRange: { min: '2026-03-01T00:00:00', max: '2026-07-01T08:15:30.125' },
      lengths: null,
    });
  });

  it('leaves out the date range of a protected date column', async () => {
    const { runDir } = await profileFixture();
    const profile = readJsonFile(path.join(runDir, 'file/app-dump/profile.json'), ProfileSchema, 'missing');
    const birthDate = profile.tables[0]?.columns.find((column) => column.column === 'birth_date');

    expect(birthDate).toMatchObject({ nullRate: 0.3333, dateRange: null });
  });

  it('proposes each class by its rule, and the user and account keys with their references', async () => {
    const { runDir, result } = await profileFixture();
    const classification = readClassification(runDir);
    const classOf = (table: string, column: string) =>
      classification.fields.find((field) => field.table === table && field.column === column);

    expect(result).toMatchObject({
      tables: 6,
      classificationKept: false,
      protectedFieldsIgnored: ['Emails and names'],
    });
    expect(classOf('public.users', 'zip')).toMatchObject({ class: 'protected', reason: 'named by protected-fields' });
    expect(classOf('public.users', 'email')?.reason).toBe('name matches a personal-data hint (email)');
    expect(classOf('analytics.Events', 'contact')).toMatchObject({
      class: 'protected',
      reason: '100% of scanned values match email',
    });
    expect(classOf('public.notes', 'body')).toMatchObject({ class: 'presence-only' });
    expect(classOf('public.accounts', 'settings')).toMatchObject({ class: 'presence-only', reason: 'json field' });
    expect(classOf('public.accounts', 'plan')).toMatchObject({ class: 'readable', identifier: false });
    expect(classOf('public.memberships', 'user_id')).toMatchObject({ class: 'readable', identifier: true });
    expect(classification.keys).toEqual({
      user: { table: 'public.users', column: 'id' },
      account: { table: 'public.accounts', column: 'id' },
      references: [
        { table: 'public.memberships', column: 'user_id', key: 'user' },
        { table: 'public.notes', column: 'user_id', key: 'user' },
        { table: 'public.memberships', column: 'account_id', key: 'account' },
        { table: 'analytics.Events', column: 'account_id', key: 'account' },
      ],
    });
  });

  it('writes no value of a text field or a protected field, and no file other than its two', async () => {
    const { runDir, before } = await profileFixture();
    const written = ['profile.json', 'classification.json'].map((name) =>
      readFileSync(path.join(runDir, 'file/app-dump', name), 'utf8'),
    );

    for (const text of written) {
      expect(text).not.toMatch(/SENTINEL|sentinel-mail|1990-04-01|1985-12-31|Ada|10001/);
    }
    expect(listFiles(runDir).filter((file) => !before.includes(file))).toEqual([
      'file/app-dump/classification.json',
      'file/app-dump/profile.json',
    ]);
  });

  it('keeps a confirmed classification and replaces an unconfirmed one', async () => {
    const { runDir } = await profileFixture();
    const file = path.join(runDir, 'file/app-dump/classification.json');
    const edited = { ...readClassification(runDir), fields: [] };
    writeFileSync(file, JSON.stringify(edited));

    await expect(writeProfile({ runDir, source: 'app-dump', root: runDir, now: NOW })).resolves.toMatchObject({
      classificationKept: false,
    });
    expect(readClassification(runDir).fields.length).toBeGreaterThan(0);

    const confirmed = { ...edited, confirmed: { by: 'Dev', at: NOW.toISOString() } };
    writeFileSync(file, JSON.stringify(confirmed));
    await expect(writeProfile({ runDir, source: 'app-dump', root: runDir, now: NOW })).resolves.toMatchObject({
      classificationKept: true,
    });
    expect(readClassification(runDir)).toEqual(confirmed);
  });

  it('redacts and counts by a kept classification, with the proposal for columns that it does not list', async () => {
    const { runDir, result: proposed } = await profileFixture();
    const file = path.join(runDir, 'file/app-dump/classification.json');
    const classification = readClassification(runDir);
    const createdAt = { table: 'public.users', column: 'created_at' };
    const confirmed = {
      ...classification,
      confirmed: { by: 'Dev', at: NOW.toISOString() },
      fields: [{ ...createdAt, class: 'protected', identifier: false, reason: 'set by the developer' }],
    };
    writeFileSync(file, JSON.stringify(confirmed));

    const result = await writeProfile({ runDir, source: 'app-dump', root: runDir, now: NOW });
    const profile = readJsonFile(path.join(runDir, 'file/app-dump/profile.json'), ProfileSchema, 'missing');
    const column = profile.tables[0]?.columns.find((entry) => entry.column === createdAt.column);

    expect(column?.dateRange).toBeNull();
    expect(result.fields).toEqual({
      ...proposed.fields,
      readable: proposed.fields.readable - 1,
      protected: proposed.fields.protected + 1,
    });
  });

  it.each([
    ['billing', 'not-file-source'],
    ['other-file', 'unsupported-format'],
    ['conversations', 'unsupported-format'],
    ['absent', 'unknown-source'],
  ])('refuses the source %s with %s', async (source, code) => {
    const runDir = makeRunDir();
    writeInputs(runDir, [
      SOURCE,
      '{ id: other-file, kind: file, domain: support, name: Ticket export, access: tickets.csv }',
      '{ id: conversations, kind: file, domain: support, name: Intercom, access: intercom, format: intercom-conversations }',
    ]);

    await expect(writeProfile({ runDir, source, root: runDir, now: NOW })).rejects.toMatchObject({ code });
  });
});

describe(parseProtectedFields, () => {
  it('keeps identifier-shaped tokens and reports the rest as ignored', () => {
    expect(parseProtectedFields('Email, public.users.Phone, notes.body, none at all, ')).toEqual({
      fields: [
        { table: undefined, column: 'email' },
        { table: 'public.users', column: 'phone' },
        { table: 'notes', column: 'body' },
      ],
      ignored: ['none at all'],
    });
    expect(parseProtectedFields(null)).toEqual({ fields: [], ignored: [] });
  });
});

// region | Helpers

/** Lists every file under a directory, relative to it, in path order. */
function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .toSorted();
}

/** Creates a run whose inputs list the fixture dump, profiles it, and returns the run, the result, and prior files. */
async function profileFixture() {
  const runDir = makeRunDir();
  writeInputs(runDir, [SOURCE], 'zip, Emails and names');
  const before = listFiles(runDir);
  const result = await writeProfile({ runDir, source: 'app-dump', root: runDir, now: NOW });
  return { runDir, result, before };
}

/** Reads the fixture run's classification. */
function readClassification(runDir: string) {
  return readJsonFile(path.join(runDir, 'file/app-dump/classification.json'), ClassificationSchema, 'missing');
}

// endregion | Helpers

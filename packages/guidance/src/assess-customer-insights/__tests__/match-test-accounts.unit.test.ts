import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { ClassificationSchema, type TestAccountMarker } from '../dump-schemas.ts';
import { matchTestAccounts } from '../match-test-accounts.ts';
import { writeProfile } from '../profile.ts';
import { readJsonFile } from '../run-files.ts';
import { makeRunDir, writeInputs } from '../test-utils/run-fixture.ts';
import { ALIAS_MARKER, COUPON_MARKER, UNMATCHED_MARKER } from '../test-utils/test-account-markers.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/aggregate-dump.sql');
const NOW = new Date('2026-12-20T12:00:00.000Z');

describe(matchTestAccounts, () => {
  it('counts each marker against the unconfirmed classification and records only counts', async () => {
    const runDir = await prepareRun([COUPON_MARKER, ALIAS_MARKER, UNMATCHED_MARKER]);

    const result = await matchTestAccounts({ runDir, source: 'app-dump', root: runDir });

    const recordPath = path.join(runDir, 'file/app-dump/test-accounts.json');
    expect(result).toEqual({
      path: recordPath,
      markers: [
        { id: 'test-coupon', field: COUPON_MARKER.field, accounts: 1 },
        { id: 'staff-alias', field: ALIAS_MARKER.field, accounts: 1 },
        { id: 'old-coupon', field: UNMATCHED_MARKER.field, accounts: 0 },
      ],
      excluded: 2,
      unmatched: ['old-coupon'],
    });
    const record = readFileSync(recordPath, 'utf8');
    for (const serialized of [record, JSON.stringify(result)]) {
      expect(serialized.toLowerCase()).not.toContain('testcoupon');
      expect(serialized.toLowerCase()).not.toContain('qa-staff');
      expect(serialized).not.toMatch(/\b(?:300|110)\b/);
    }
  });

  it('writes an empty record for a source without markers', async () => {
    const runDir = await prepareRun([]);

    await expect(matchTestAccounts({ runDir, source: 'app-dump', root: runDir })).resolves.toMatchObject({
      markers: [],
      excluded: 0,
      unmatched: [],
    });
  });

  it('refuses a marker table without an account key column, naming the marker', async () => {
    const runDir = await prepareRun([{ ...COUPON_MARKER, field: { table: 'public.users', column: 'email' } }]);

    await expect(matchTestAccounts({ runDir, source: 'app-dump', root: runDir })).rejects.toMatchObject({
      code: 'unjoinable',
      message: expect.stringContaining('"test-coupon"'),
    });
  });

  it('refuses a source that has not been profiled', async () => {
    const runDir = makeRunDir();
    writeInputs(runDir, [buildSource()]);

    await expect(matchTestAccounts({ runDir, source: 'app-dump', root: runDir })).rejects.toMatchObject({
      code: 'missing-classification',
    });
  });

  it('runs from the CLI, and the record validates as the test-accounts kind', async () => {
    const runDir = await prepareRun([COUPON_MARKER]);
    const context = { root: runDir, now: () => NOW };

    expect(await runCli(['match-test-accounts', '--run-dir', runDir, '--source', 'app-dump'], context)).toMatchObject({
      ok: true,
      excluded: 1,
    });
    expect(
      await runCli(
        ['validate', '--kind', 'test-accounts', '--file', path.join(runDir, 'file/app-dump/test-accounts.json')],
        context,
      ),
    ).toMatchObject({ ok: true });
    expect(await runCli(['schema', '--kind', 'test-accounts'], context)).toMatchObject({
      ok: true,
      schema: { type: 'object' },
    });
  });
});

// region | Helpers

/** Returns the `inputs.md` entry of the fixture dump. */
function buildSource(): string {
  return `{ id: app-dump, kind: file, domain: application, name: App dump, access: "${FIXTURE}", format: postgres-plain }`;
}

/** Creates a run that lists the fixture dump with the given markers and profiles it, leaving it unconfirmed. */
async function prepareRun(markers: readonly TestAccountMarker[]): Promise<string> {
  const runDir = makeRunDir();
  writeInputs(runDir, [buildSource()], undefined, [], markers);
  await writeProfile({ runDir, source: 'app-dump', root: runDir, now: NOW });
  const classification = readJsonFile(
    path.join(runDir, 'file/app-dump/classification.json'),
    ClassificationSchema,
    'missing',
  );
  const classOf = (table: string, column: string) =>
    classification.fields.find((field) => field.table === table && field.column === column)?.class;
  expect(classification.confirmed).toBeNull();
  expect(classOf('public.accounts', 'subscription')).toBe('presence-only');
  expect(classOf('public.account_contacts', 'login_alias')).toBe('protected');
  return runDir;
}

// endregion | Helpers

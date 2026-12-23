import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { writeAggregates } from '../aggregate.ts';
import { confirmClassification } from '../classification.ts';
import { type Aggregate, ClassificationSchema, type TestAccountMarker } from '../dump-schemas.ts';
import { writeProfile } from '../profile.ts';
import { readJsonFile, writeJsonFile } from '../run-files.ts';
import { AnswersSchema } from '../schemas.ts';
import {
  buildAggregate,
  buildAggregateCoverage,
  buildAggregatePlan,
  FEATURE_AREAS,
} from '../test-utils/aggregate-plan.ts';
import { makeRunDir, writeInputs } from '../test-utils/run-fixture.ts';
import { ALIAS_MARKER, COUPON_MARKER, UNMATCHED_MARKER } from '../test-utils/test-account-markers.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/aggregate-dump.sql');
const NOW = new Date('2026-12-20T12:00:00.000Z');
const BIO_TEXT = 'SECRET-BIO-TEXT';

const MARKERS = [COUPON_MARKER, ALIAS_MARKER, UNMATCHED_MARKER];

const EVENTS = {
  table: 'public.events',
  window: { field: { table: 'public.events', column: 'occurred_at' }, from: '2026-01-01', to: '2026-06-30' },
  measures: [{ name: 'active', counts: 'users' }],
} satisfies Partial<Aggregate>;

const INVOICES = {
  table: 'public.invoices',
  window: { field: { table: 'public.invoices', column: 'issued_at' }, from: '2026-01-01', to: '2026-06-30' },
  measures: [
    { name: 'invoiced', counts: 'customers' },
    { name: 'billed', counts: 'amount', field: { table: 'public.invoices', column: 'amount' }, currency: 'CAD' },
  ],
} satisfies Partial<Aggregate>;

const PAYMENTS = {
  table: 'public.payments',
  window: { field: { table: 'public.payments', column: 'paid_at' }, from: '2026-01-01', to: '2026-06-30' },
} satisfies Partial<Aggregate>;

describe(writeAggregates, () => {
  it('works from the classification that profile proposes for the fixture', async () => {
    const runDir = await prepareRun();
    const classification = readJsonFile(
      path.join(runDir, 'file/app-dump/classification.json'),
      ClassificationSchema,
      'missing',
    );
    const classOf = (table: string, column: string): string | undefined =>
      classification.fields.find((field) => field.table === table && field.column === column)?.class;

    expect(classOf('public.users', 'bio')).toBe('presence-only');
    expect(classOf('public.users', 'email')).toBe('protected');
    expect(classification.keys.user).toEqual({ table: 'public.users', column: 'id' });
    expect(classification.keys.account).toEqual({ table: 'public.accounts', column: 'id' });
  });

  it('counts distinct users per group, disambiguates colliding slugs, and suppresses small groups', async () => {
    const answer = await aggregateOne(
      buildAggregate({ groupBy: [{ field: { table: 'public.users', column: 'plan' }, by: 'value' }] }),
    );

    expect(answer.status).toBe('answered');
    expect(answer.figures).toEqual([
      { name: 'signed-up-n-a', value: 5, counts: 'users' },
      { name: 'signed-up-pro', value: 5, counts: 'users' },
      { name: 'signed-up-n-a-2', value: 5, counts: 'users' },
      { name: 'signed-up-pro-2', value: 5, counts: 'users' },
      { name: 'signed-up-value', value: 5, counts: 'users' },
    ]);
    expect(answer.definitions).toContain('2 groups were suppressed');
    expect(answer.definitions).toContain('n-a = "N/A"; pro = "Pro"; n-a-2 = "n-a"; pro-2 = "pro"; value = "日本"');
    expect(answer.definitions).not.toContain('tiny');
  });

  it('keeps two keys above 2^53 distinct', async () => {
    const answer = await aggregateOne(
      buildAggregate({ filters: [{ field: { table: 'public.users', column: 'plan' }, op: 'eq', value: 'Pro' }] }),
    );

    expect(answer.figures).toEqual([{ name: 'signed-up', value: 5, counts: 'users' }]);
    expect(answer.filters).toBe('public.users.plan = "Pro".');
  });

  it('includes the last day of the window and reports a snapshot from the earliest profiled date', async () => {
    const answer = await aggregateOne(
      buildAggregate({
        window: { field: { table: 'public.users', column: 'created_at' }, from: null, to: '2026-06-30' },
      }),
    );

    expect(answer.window).toEqual({ from: '2026-01-15', to: '2026-06-30' });
    expect(answer.figures).toEqual([{ name: 'signed-up', value: 28, counts: 'users' }]);
  });

  it('buckets a zoned timestamp into its UTC month', async () => {
    const answer = await aggregateOne(
      buildAggregate({ groupBy: [{ field: { table: 'public.users', column: 'created_at' }, by: 'month' }] }),
    );

    expect(answer.figures).toEqual([
      { name: 'signed-up-2026-02', value: 5, counts: 'users' },
      { name: 'signed-up-2026-03', value: 11, counts: 'users' },
      { name: 'signed-up-2026-04', value: 5, counts: 'users' },
    ]);
  });

  it('groups by the presence of a presence-only field without reading its text', async () => {
    const { runDir, answer, result } = await aggregateOneWithRun(
      buildAggregate({ groupBy: [{ field: { table: 'public.users', column: 'bio' }, by: 'presence' }] }),
    );

    expect(answer.figures).toEqual([
      { name: 'signed-up-absent', value: 20, counts: 'users' },
      { name: 'signed-up-present', value: 8, counts: 'users' },
    ]);
    expect(readFileSync(path.join(runDir, 'file/app-dump/answers.json'), 'utf8')).not.toContain(BIO_TEXT);
    expect(JSON.stringify(result)).not.toContain(BIO_TEXT);
  });

  it('sums an amount exactly over distinct base rows when a join repeats them', async () => {
    const answer = await aggregateOne(
      buildAggregate({
        ...PAYMENTS,
        joins: [
          {
            key: 'user',
            from: { table: 'public.payments', column: 'user_id' },
            to: { table: 'public.users', column: 'id' },
          },
          {
            key: 'user',
            from: { table: 'public.users', column: 'id' },
            to: { table: 'public.memberships', column: 'user_id' },
          },
        ],
        measures: [
          { name: 'payers', counts: 'users' },
          { name: 'revenue', counts: 'amount', field: { table: 'public.payments', column: 'amount' }, currency: 'CAD' },
        ],
      }),
    );

    expect(answer.figures).toEqual([
      { name: 'payers', value: 5, counts: 'users' },
      { name: 'revenue', value: 65, counts: 'amount', currency: 'CAD' },
    ]);
    expect(answer.definitions).toContain('Inner join to public.memberships');
  });

  it('counts the sender column that keys names on a table with two user references', async () => {
    const answer = await aggregateOne(
      buildAggregate({
        area: 'messaging',
        table: 'public.messages',
        window: { field: { table: 'public.messages', column: 'sent_at' }, from: '2026-01-01', to: '2026-06-30' },
        keys: { user: { table: 'public.messages', column: 'sender_id' } },
        measures: [{ name: 'senders', counts: 'users' }],
      }),
    );

    expect(answer.figures).toEqual([{ name: 'senders', value: 5, counts: 'users' }]);
  });

  it('declines an aggregate whose every group is suppressed, and still writes the answers', async () => {
    const { answer, result } = await aggregateOneWithRun(
      buildAggregate({ filters: [{ field: { table: 'public.users', column: 'plan' }, op: 'in', value: ['tiny'] }] }),
    );

    expect(answer).toMatchObject({ status: 'declined', figures: [] });
    expect(result).toMatchObject({ aggregates: 1, figures: 0, suppressedGroups: 1, declined: 1 });
  });

  describe('with test-account markers', () => {
    it('drops the test accounts from a customer count and an amount sum, and keeps a row without an account', async () => {
      const without = await aggregateOne(buildAggregate(INVOICES));
      const { answer, result } = await aggregateOneWithRun(buildAggregate(INVOICES), { markers: MARKERS });

      expect(without.figures).toEqual([
        { name: 'invoiced', value: 7, counts: 'customers' },
        { name: 'billed', value: 561, counts: 'amount', currency: 'CAD' },
      ]);
      expect(answer.figures).toEqual([
        { name: 'invoiced', value: 5, counts: 'customers' },
        { name: 'billed', value: 51, counts: 'amount', currency: 'CAD' },
      ]);
      expect(answer.definitions).toMatch(
        /Test accounts excluded on public\.invoices\.account_id: 2 distinct accounts \(test-coupon: 1, staff-alias: 1, old-coupon: 0\)\.$/,
      );
      expect(result).toMatchObject({ excludedAccounts: 2, unmatchedMarkers: ['old-coupon'] });
    });

    it('drops the users of test accounts from a users-only aggregate on a table without an account column', async () => {
      // The fixture's memberships contain a row of the test account without a user.
      const without = await aggregateOne(buildAggregate(EVENTS));
      const answer = await aggregateOne(buildAggregate(EVENTS), { markers: MARKERS });

      expect(without.figures).toEqual([{ name: 'active', value: 15, counts: 'users' }]);
      expect(answer.figures).toEqual([{ name: 'active', value: 9, counts: 'users' }]);
      expect(answer.definitions).toContain(
        'Test accounts excluded on public.events.user_id, a user being excluded when public.memberships.account_id maps the user to an excluded account',
      );
    });

    it('records neither a marker value nor an excluded account ID', async () => {
      const { runDir, result } = await aggregateOneWithRun(buildAggregate(INVOICES), { markers: MARKERS });

      for (const serialized of [
        readFileSync(path.join(runDir, 'file/app-dump/answers.json'), 'utf8'),
        JSON.stringify(result),
      ]) {
        expect(serialized.toLowerCase()).not.toContain('testcoupon');
        expect(serialized.toLowerCase()).not.toContain('qa-staff');
        expect(serialized).not.toMatch(/\b(?:300|110)\b/);
      }
    });

    it('leaves the answers of a run without markers unchanged', async () => {
      const answer = await aggregateOne(buildAggregate());

      expect(answer.definitions).not.toContain('Test accounts');
    });
  });

  it('refuses an unconfirmed classification', async () => {
    const runDir = await prepareRun({ confirm: false });
    writeJsonFile(path.join(runDir, 'file/app-dump/plan.json'), buildAggregatePlan());

    await expect(writeAggregates({ runDir, source: 'app-dump', root: runDir })).rejects.toMatchObject({
      code: 'unconfirmed-classification',
    });
  });

  it('refuses a source whose format is not a database dump', async () => {
    const runDir = makeRunDir();
    writeInputs(runDir, [
      '{ id: conversations, kind: file, domain: support, name: Intercom, access: intercom, format: intercom-conversations }',
    ]);

    await expect(writeAggregates({ runDir, source: 'conversations', root: runDir })).rejects.toMatchObject({
      code: 'unsupported-format',
    });
  });

  it('refuses a group-by with more groups than the cap, and leaves the earlier answers in place', async () => {
    const runDir = await prepareRun({ dump: buildWideDump(101) });
    writeJsonFile(path.join(runDir, 'file/app-dump/answers.json'), { answers: [] });
    writeJsonFile(
      path.join(runDir, 'file/app-dump/plan.json'),
      buildAggregatePlan([
        buildAggregate({ groupBy: [{ field: { table: 'public.users', column: 'plan' }, by: 'value' }] }),
      ]),
    );

    await expect(writeAggregates({ runDir, source: 'app-dump', root: runDir })).rejects.toMatchObject({
      code: 'too-many-groups',
    });
    expect(readJsonFile(path.join(runDir, 'file/app-dump/answers.json'), AnswersSchema, 'missing')).toEqual({
      answers: [],
    });
  });

  it('does not count a month group-by toward the cap', async () => {
    const runDir = await prepareRun({ dump: buildWideDump(60, ['2026-01-10', '2026-02-10']) });
    writeJsonFile(
      path.join(runDir, 'file/app-dump/plan.json'),
      buildAggregatePlan([
        buildAggregate({
          groupBy: [
            { field: { table: 'public.users', column: 'plan' }, by: 'value' },
            { field: { table: 'public.users', column: 'created_at' }, by: 'month' },
          ],
        }),
      ]),
    );

    await expect(writeAggregates({ runDir, source: 'app-dump', root: runDir })).resolves.toMatchObject({
      suppressedGroups: 120,
      declined: 1,
    });
  });

  it('refuses a summed value that is not a decimal, without naming it', async () => {
    const dump = readFileSync(FIXTURE, 'utf8').replace('\t33.33\t', '\tNaN\t');
    const runDir = await prepareRun({ dump });
    writeJsonFile(
      path.join(runDir, 'file/app-dump/plan.json'),
      buildAggregatePlan([
        buildAggregate({
          ...PAYMENTS,
          measures: [
            {
              name: 'revenue',
              counts: 'amount',
              field: { table: 'public.payments', column: 'amount' },
              currency: 'CAD',
            },
          ],
        }),
      ]),
    );

    const failure = writeAggregates({ runDir, source: 'app-dump', root: runDir });

    await expect(failure).rejects.toMatchObject({
      code: 'invalid-amount',
      message: 'public.payments.amount holds a value that is not a decimal',
    });
    await expect(failure).rejects.not.toHaveProperty('message', expect.stringContaining('NaN'));
  });
});

// region | Helpers

/** Computes one aggregate on the fixture and returns its answer. */
async function aggregateOne(aggregate: Aggregate, options: { markers?: readonly TestAccountMarker[] } = {}) {
  return (await aggregateOneWithRun(aggregate, options)).answer;
}

/** Computes one aggregate on the fixture and returns the run directory, the answer, and the result. */
async function aggregateOneWithRun(aggregate: Aggregate, options: { markers?: readonly TestAccountMarker[] } = {}) {
  const runDir = await prepareRun(options);
  writeJsonFile(path.join(runDir, 'file/app-dump/plan.json'), buildAggregatePlan([aggregate]));
  const result = await writeAggregates({ runDir, source: 'app-dump', root: runDir });
  const { answers } = readJsonFile(path.join(runDir, 'file/app-dump/answers.json'), AnswersSchema, 'missing');
  const [answer] = answers;
  if (answer === undefined) throw new Error('aggregate wrote no answer');
  return { runDir, answer, result };
}

/**
 * Returns a plain dump with one distinct plan per index, and one user of that plan on each of the given days. It also
 * defines `public.messages`, the table of the test feature areas.
 */
function buildWideDump(plans: number, days: readonly string[] = ['2026-02-01']): string {
  const rows = days.flatMap((day, dayIndex) =>
    Array.from(
      { length: plans },
      (_value, index) => `${dayIndex * plans + index + 1}\tplan-${index}\t${day} 00:00:00+00`,
    ),
  );
  return [
    'CREATE TABLE public.users (',
    '    id bigint NOT NULL,',
    '    plan text,',
    '    created_at timestamp with time zone NOT NULL',
    ');',
    '',
    'COPY public.users (id, plan, created_at) FROM stdin;',
    ...rows,
    String.raw`\.`,
    '',
    'ALTER TABLE ONLY public.users',
    '    ADD CONSTRAINT users_pkey PRIMARY KEY (id);',
    '',
    'CREATE TABLE public.messages (',
    '    sender_id bigint NOT NULL',
    ');',
    '',
  ].join('\n');
}

/**
 * Creates a run that lists the dump as a file source with the test feature areas, any test-account markers, and a
 * coverage that routes `AC01` to it, profiles it, and confirms its classification unless told not to.
 */
async function prepareRun(
  options: { dump?: string; confirm?: boolean; markers?: readonly TestAccountMarker[] } = {},
): Promise<string> {
  const runDir = makeRunDir();
  let access = FIXTURE;
  if (options.dump !== undefined) {
    access = path.join(runDir, 'dump.sql');
    writeFileSync(access, options.dump);
  }
  writeInputs(
    runDir,
    [`{ id: app-dump, kind: file, domain: application, name: App dump, access: "${access}", format: postgres-plain }`],
    undefined,
    FEATURE_AREAS,
    options.markers,
  );
  writeJsonFile(path.join(runDir, 'coverage.json'), { entries: buildAggregateCoverage() });
  await writeProfile({ runDir, source: 'app-dump', root: runDir, now: NOW });
  if (options.confirm !== false) confirmClassification({ runDir, source: 'app-dump', by: 'Dana', now: NOW });
  return runDir;
}

// endregion | Helpers

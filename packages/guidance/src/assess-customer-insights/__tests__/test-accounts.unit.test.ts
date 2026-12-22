import { describe, expect, it } from 'vitest';

import { parseDumpLines } from '../dump-reader.ts';
import type { TestAccountMarker } from '../dump-schemas.ts';
import { bindMarkers, TestAccountCollector } from '../test-accounts.ts';
import { buildCatalogClassification, buildCatalogProfile } from '../test-utils/aggregate-catalog.ts';

const COUPON: TestAccountMarker = {
  id: 'test-coupon',
  source: 'app-dump',
  field: { table: 'public.accounts', column: 'subscription' },
  match: 'contains',
  values: ['TestCoupon'],
};

const ALIAS: TestAccountMarker = {
  id: 'staff-alias',
  source: 'app-dump',
  field: { table: 'public.memberships', column: 'login_alias' },
  match: 'equals',
  values: ['qa@staff'],
};

const NULL = String.raw`\N`;

const DUMP = [
  'CREATE TABLE public.accounts (',
  '    id bigint NOT NULL,',
  '    tier text,',
  '    subscription jsonb',
  ');',
  '',
  'COPY public.accounts (id, tier, subscription) FROM stdin;',
  row('101', 'gold', '{"discounts": [{"coupon": "TESTCOUPON-2026"}]}'),
  row('102', 'gold', '{"discounts": []}'),
  row('103', 'gold', NULL),
  row(NULL, 'gold', '{"coupon": "testcoupon"}'),
  String.raw`\.`,
  '',
  'CREATE TABLE public.memberships (',
  '    user_id bigint NOT NULL,',
  '    account_id bigint,',
  '    login_alias text',
  ');',
  '',
  'COPY public.memberships (user_id, login_alias, account_id) FROM stdin;',
  row('1', 'QA@Staff', '104'),
  row('2', 'qa@staff.example', '105'),
  row('3', 'qa@staff', NULL),
  String.raw`\.`,
];

describe(TestAccountCollector, () => {
  it('collects the accounts of a contains marker on a JSON column and an equals marker on a protected column', async () => {
    const matches = await collect([COUPON, ALIAS]);

    expect(matches).toEqual({ 'test-coupon': ['101'], 'staff-alias': ['104'] });
  });

  it('returns an empty set for a marker without a match', async () => {
    const matches = await collect([{ ...COUPON, values: ['NO-SUCH-COUPON'] }]);

    expect(matches).toEqual({ 'test-coupon': [] });
  });

  it('reads a COPY block without a column list in the order of its table definition', async () => {
    const lines = DUMP.map((line) =>
      line.replace('COPY public.accounts (id, tier, subscription)', 'COPY public.accounts'),
    );

    expect(await collect([COUPON], lines)).toEqual({ 'test-coupon': ['101'] });
  });

  it('passes every event through its tap', async () => {
    const collector = new TestAccountCollector(bind([COUPON]));
    const tapped = await Array.fromAsync(collector.tap(parseDumpLines(DUMP)));

    expect(tapped).toEqual(await Array.fromAsync(parseDumpLines(DUMP)));
    expect([...collector.listExcluded()]).toEqual(['101']);
  });
});

describe(bindMarkers, () => {
  it('binds a marker on the account table to its own key column, and one on a reference table to the reference', () => {
    expect(bind([COUPON, ALIAS]).map((bound) => bound.accountColumn)).toEqual(['id', 'account_id']);
  });

  it.each([
    [
      'a field that the profile does not record',
      { ...COUPON, field: { table: 'public.accounts', column: 'coupon' } },
      'unknown-field',
    ],
    [
      'a table without an account key column',
      { ...COUPON, field: { table: 'public.users', column: 'email' } },
      'unjoinable',
    ],
  ])('refuses %s, naming the marker', (_label, marker, code) => {
    expect(() => bind([marker])).toThrow(
      expect.objectContaining({ code, message: expect.stringContaining('"test-coupon"') }),
    );
  });

  it('refuses a marker when the classification does not confirm an account key', () => {
    const classification = buildCatalogClassification();
    classification.keys.account = null;

    expect(() => bindMarkers({ markers: [COUPON], classification, profile: buildCatalogProfile() })).toThrow(
      expect.objectContaining({ code: 'missing-key' }),
    );
  });

  it('refuses a table with two account key columns', () => {
    const classification = buildCatalogClassification();
    classification.keys.references.push({ table: 'public.memberships', column: 'user_id', key: 'account' });

    expect(() => bindMarkers({ markers: [ALIAS], classification, profile: buildCatalogProfile() })).toThrow(
      expect.objectContaining({ code: 'ambiguous-key', message: expect.stringContaining('"staff-alias"') }),
    );
  });
});

// region | Helpers

/** Joins the fields of one `COPY` row. */
function row(...fields: string[]): string {
  return fields.join('\t');
}

/** Binds markers against the test catalog. */
function bind(markers: readonly TestAccountMarker[]) {
  return bindMarkers({ markers, classification: buildCatalogClassification(), profile: buildCatalogProfile() });
}

/** Collects the markers' accounts from dump lines, as sorted arrays by marker ID. */
async function collect(markers: readonly TestAccountMarker[], lines: readonly string[] = DUMP) {
  const collector = new TestAccountCollector(bind(markers));
  for await (const event of parseDumpLines(lines)) collector.observe(event);
  return Object.fromEntries([...collector.matches].map(([id, accounts]) => [id, [...accounts].toSorted()]));
}

// endregion | Helpers

import type { TestAccountMarker } from '../dump-schemas.ts';

/** A marker on the fixture's JSON subscription column, which matches account 300 through a nested coupon. */
export const COUPON_MARKER: TestAccountMarker = {
  id: 'test-coupon',
  source: 'app-dump',
  field: { table: 'public.accounts', column: 'subscription' },
  match: 'contains',
  values: ['testcoupon'],
};

/** A marker on the fixture's protected login alias, which matches account 110. */
export const ALIAS_MARKER: TestAccountMarker = {
  id: 'staff-alias',
  source: 'app-dump',
  field: { table: 'public.account_contacts', column: 'login_alias' },
  match: 'equals',
  values: ['QA-STAFF@example.com'],
};

/** A marker that does not match any account of the fixture. */
export const UNMATCHED_MARKER: TestAccountMarker = {
  id: 'old-coupon',
  source: 'app-dump',
  field: { table: 'public.accounts', column: 'subscription' },
  match: 'contains',
  values: ['RETIRED-COUPON'],
};

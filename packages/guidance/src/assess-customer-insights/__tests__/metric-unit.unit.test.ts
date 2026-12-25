import { describe, expect, it } from 'vitest';

import { describeMetricUnit } from '../metric-unit.ts';

const WINDOW = { from: '2026-01-01', to: '2026-06-30' };

describe(describeMetricUnit, () => {
  it('names the counted population, the currency and whose money an amount is, or another unit', () => {
    expect(describeMetricUnit({ name: 'paying', counts: 'users', window: WINDOW, value: '146' })).toBe('users');
    expect(
      describeMetricUnit({ name: 'invoice errors', counts: 'conversations', window: WINDOW, value: '12 of 48' }),
    ).toBe('conversations');
    expect(
      describeMetricUnit({
        name: 'mrr',
        counts: 'amount',
        currency: 'USD',
        of: 'customers',
        window: WINDOW,
        value: '4,316.94',
      }),
    ).toBe('USD from customers');
    expect(
      describeMetricUnit({ name: 'active', counts: 'other', unit: 'subscriptions', window: WINDOW, value: '212' }),
    ).toBe('subscriptions');
  });
});

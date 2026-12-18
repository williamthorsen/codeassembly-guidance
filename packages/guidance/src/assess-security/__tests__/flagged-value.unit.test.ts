import { describe, expect, it } from 'vitest';

import { describeFlaggedValue } from '../flagged-value.ts';

// Assembled at run time so that the source does not contain anything that a secret scanner reads as a credential.
const BODY = ['4eC39HqLy', 'jWDarjtT1', 'zdp7dc'].join('');
const STRIPE_LIVE = ['sk', 'live', BODY].join('_');
const STRIPE_TEST = ['sk', 'test', BODY].join('_');
const AWS_LONG_TERM = ['AK', 'IA', '2JX7QW4NV9RKD3PL'].join('');
const AWS_TEMPORARY = ['AS', 'IA', '2JX7QW4NV9RKD3PL'].join('');
const GITHUB_CLASSIC = ['gh', 'p_', 'q7vN2kD9w3Mx8PzR5tL1yB4hC6fJ0sA2xQ'].join('');
const LIVE_LOOKING = [STRIPE_LIVE, AWS_LONG_TERM, GITHUB_CLASSIC];

describe('describeFlaggedValue', () => {
  it.each([
    [STRIPE_LIVE, 'sk_live_', 'Stripe live secret key'],
    [STRIPE_TEST, 'sk_test_', 'Stripe test secret key'],
    [AWS_LONG_TERM, 'AKIA', 'AWS long-term access key ID'],
    [AWS_TEMPORARY, 'ASIA', 'AWS temporary access key ID'],
    ['github_pat_11ABCDEFG0123456789', 'github_pat_', 'GitHub fine-grained token'],
  ])('reports the prefix of %s', (value, prefix, prefixKind) => {
    expect(describeFlaggedValue(value)).toMatchObject({ prefix, prefixKind, length: value.length });
  });

  it('reports no prefix for a value without a known one', () => {
    expect(describeFlaggedValue('q7vn2kd9w3mx8pzr5tl1')).toMatchObject({ prefix: null, prefixKind: null });
  });

  it.each([
    ['AKIAIOSFODNN7EXAMPLE', 'example'],
    ['changeme', 'changeme'],
    ['my-dummy-token', 'dummy'],
    ['your_api_key_here', 'your'],
    ['sk_test_xxxxxxxxxxxx', 'xxx'],
    ['aaaaaaa', 'repeated-character'],
    ['abababababab', 'few-distinct-characters'],
    ['1234567890', 'ascending-run'],
    ['<API_KEY>', 'template'],
    ['${SECRET}', 'template'],
  ])('names the dummy pattern of %s', (value, dummy) => {
    expect(describeFlaggedValue(value).dummy).toBe(dummy);
  });

  it.each([
    ['a test key, which is a real credential', STRIPE_TEST],
    ['a word that contains `your`', 'yoursecretvalue9'],
    ['a short ascending run', 'abcde'],
  ])('reports no dummy pattern for %s', (_label, value) => {
    expect(describeFlaggedValue(value).dummy).toBeNull();
  });

  it('reports entropy in bits per character, rounded to one decimal', () => {
    expect(describeFlaggedValue('aaaa').entropy).toBe(0);
    expect(describeFlaggedValue('abcd').entropy).toBe(2);
    expect(describeFlaggedValue('').entropy).toBe(0);
  });

  it.each(LIVE_LOOKING)('repeats no part of %s beyond its prefix', (value) => {
    const facts = describeFlaggedValue(value);
    const serialized = JSON.stringify(facts);
    const rest = value.slice(facts.prefix?.length ?? 0);
    for (let start = 0; start + 4 <= rest.length; start += 1) {
      expect(serialized).not.toContain(rest.slice(start, start + 4));
    }
  });
});

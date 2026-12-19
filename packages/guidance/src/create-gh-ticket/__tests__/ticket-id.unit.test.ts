import { describe, expect, it } from 'vitest';

import { buildTicketId, parseIssueNumber, parseIssueUrl } from '../ticket-id.ts';

describe(buildTicketId, () => {
  it.each([
    { refPrefix: '#', expected: '123' },
    { refPrefix: '', expected: '123' },
    { refPrefix: 'ABC-', expected: 'ABC-123' },
  ])('builds $expected under the prefix "$refPrefix"', ({ refPrefix, expected }) => {
    expect(buildTicketId(refPrefix, 123)).toBe(expected);
  });
});

describe(parseIssueNumber, () => {
  it.each([
    { ticketId: '123', refPrefix: '#' },
    { ticketId: '#123', refPrefix: '#' },
    { ticketId: '123', refPrefix: '' },
    { ticketId: 'ABC-123', refPrefix: 'ABC-' },
  ])('reads 123 from $ticketId under the prefix "$refPrefix"', ({ ticketId, refPrefix }) => {
    expect(parseIssueNumber(ticketId, refPrefix)).toBe(123);
  });

  it.each([
    { ticketId: '123', refPrefix: 'ABC-' },
    { ticketId: 'ABC-12x', refPrefix: 'ABC-' },
    { ticketId: '0', refPrefix: '#' },
  ])('rejects $ticketId under the prefix "$refPrefix"', ({ ticketId, refPrefix }) => {
    expect(() => parseIssueNumber(ticketId, refPrefix)).toThrow('--ticket-id');
  });
});

describe(parseIssueUrl, () => {
  it('reads the URL and the number from the output of gh issue create', () => {
    const stdout = 'Creating issue in acme/site\n\nhttps://github.com/acme/site/issues/12\n';

    expect(parseIssueUrl(stdout)).toEqual({ number: 12, url: 'https://github.com/acme/site/issues/12' });
  });

  it('returns undefined for output without an issue URL', () => {
    expect(parseIssueUrl('https://github.com/acme/site/pull/12\n')).toBeUndefined();
  });
});

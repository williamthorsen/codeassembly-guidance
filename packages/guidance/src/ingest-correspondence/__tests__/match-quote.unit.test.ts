import { describe, expect, it } from 'vitest';

import { matchQuote } from '../match-quote.ts';

const DOCUMENT = 'Hello,\n\nPayment is due within\n30 days of the invoice date.\n\nRegards, Café Noir';

describe(matchQuote, () => {
  it('matches a quote that crosses a line break of the document', () => {
    expect(matchQuote({ quote: 'Payment is due within 30 days', document: DOCUMENT })).toBe(true);
  });

  it('matches across differences in Unicode normalization', () => {
    expect(matchQuote({ quote: 'Café Noir', document: DOCUMENT })).toBe(true);
  });

  it('rejects a quote that differs in case or punctuation', () => {
    expect(matchQuote({ quote: 'payment is due within 30 days', document: DOCUMENT })).toBe(false);
    expect(matchQuote({ quote: 'invoice date!', document: DOCUMENT })).toBe(false);
  });

  it('rejects a quote drawn from the quoted history of an earlier message', () => {
    const reply =
      'Yes, that is correct.\n\nOn Monday, Dev wrote:\n> The infra branch is the one to be reviewed (clause 3.1).\n';
    expect(matchQuote({ quote: 'Yes, that is correct.', document: reply })).toBe(true);
    expect(matchQuote({ quote: 'the one to be reviewed (clause 3.1)', document: reply })).toBe(false);
  });

  it('rejects an empty or whitespace-only quote', () => {
    expect(matchQuote({ quote: ' \n ', document: DOCUMENT })).toBe(false);
  });
});

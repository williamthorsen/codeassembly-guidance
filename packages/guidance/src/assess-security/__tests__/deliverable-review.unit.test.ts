import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type DeliverableReview, validateDeliverableReview } from '../deliverable-review.ts';
import { extractDeliverableText } from '../deliverable-text.ts';

const HTML = [
  '<html><body><h2>Executive summary</h2>',
  '<p>The service is <strong>exposed</strong> to account takeover\nthrough the reset link.</p>',
  '<table><tr><th scope="col">Theme</th><th scope="col">Fix</th></tr><tr><td>Session handling</td><td>Rotate tokens</td></tr></table>',
  '</body></html>',
].join('');

describe('validateDeliverableReview', () => {
  it('accepts quotes from the extracted text across inline markup, line breaks, and table cells', () => {
    const { file, text } = writeFiles({
      points: [
        buildPoint({ id: 'P01', quote: 'The service is exposed to account takeover through the reset link.' }),
        buildPoint({ id: 'P02', kind: 'ineffective-fix', quote: 'Rotate tokens' }),
        buildPoint({ id: 'P03', kind: 'client-question', quote: null, suggestion: null }),
      ],
    });

    expect(() => validateDeliverableReview(file, text)).not.toThrow();
  });

  it('accepts a review without points', () => {
    const { file, text } = writeFiles({ points: [] });

    expect(() => validateDeliverableReview(file, text)).not.toThrow();
  });

  it('names each point whose quote the deliverable text does not contain', () => {
    const { file, text } = writeFiles({
      points: [
        buildPoint({ id: 'P01', quote: 'Rotate tokens' }),
        buildPoint({ id: 'P02', quote: 'The service is safe' }),
        buildPoint({ id: 'P03', quote: 'every endpoint' }),
      ],
    });

    expect(() => validateDeliverableReview(file, text)).toThrow(/quote of P02, P03$/);
  });

  it.each([
    ['a duplicate ID', [buildPoint({ id: 'P01' }), buildPoint({ id: 'P01' })], /duplicate ID P01/],
    ['a null quote on a kind other than client-question', [buildPoint({ quote: null })], /unsupported-claim needs one/],
    ['an unknown kind', [{ ...buildPoint(), kind: 'style' }], /points\.0\.kind/],
    ['a malformed ID', [buildPoint({ id: 'X1' })], /points\.0\.id/],
  ])('refuses %s as invalid-input', (_label, points, message) => {
    const { file, text } = writeFiles({ points });

    expect(() => validateDeliverableReview(file, text)).toThrow(expect.objectContaining({ code: 'invalid-input' }));
    expect(() => validateDeliverableReview(file, text)).toThrow(message);
  });

  it('refuses a deliverable text that cannot be read', () => {
    const { file, scratch } = writeFiles({ points: [] });

    expect(() => validateDeliverableReview(file, path.join(scratch, 'missing.md'))).toThrow(
      expect.objectContaining({ code: 'invalid-input' }),
    );
  });
});

// region | Helpers

/** Builds a valid point whose quote the fixture's text contains, with `overrides` applied. */
function buildPoint(overrides: Partial<DeliverableReview['points'][number]> = {}): DeliverableReview['points'][number] {
  return {
    id: 'P01',
    kind: 'unsupported-claim',
    section: 'Executive summary',
    quote: 'account takeover',
    concern: 'The findings show one path to takeover, not a general exposure.',
    suggestion: 'Name the reset link as the only path.',
    ...overrides,
  };
}

/** Writes `review` and the fixture deliverable's extracted text to a scratch directory. */
function writeFiles(review: unknown): { file: string; text: string; scratch: string } {
  const scratch = makeScratchDir('security-deliverable-review-');
  const file = path.join(scratch, 'review.json');
  const text = path.join(scratch, 'text.md');
  writeFileSync(file, JSON.stringify(review));
  writeFileSync(text, extractDeliverableText(HTML));
  return { file, text, scratch };
}

// endregion | Helpers

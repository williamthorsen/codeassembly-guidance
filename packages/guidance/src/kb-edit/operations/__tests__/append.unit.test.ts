import { describe, expect, it } from 'vitest';

import { buildStoredAssertion } from '../../test-utils/build-stored-assertion.ts';
import { append } from '../append.ts';

const NOW = new Date('2026-05-24T14:35:00Z');

describe(append, () => {
  it('appends the addition after a separating blank line and bumps updatedAt', () => {
    const result = append(buildStoredAssertion({ body: 'First paragraph.' }), 'Second paragraph.', NOW);

    expect(result).toEqual({
      ok: true,
      changes: { body: 'First paragraph.\n\nSecond paragraph.\n', updatedAt: '2026-05-24T14:35:00Z' },
    });
  });

  it('trims trailing whitespace from the existing body before appending', () => {
    const result = append(buildStoredAssertion({ body: 'First paragraph.\n\n\n' }), 'Second paragraph.', NOW);

    expect(result.ok && result.changes.body).toBe('First paragraph.\n\nSecond paragraph.\n');
  });

  it('trims trailing whitespace from the addition', () => {
    const result = append(buildStoredAssertion({ body: 'First.' }), 'Second paragraph.\n\n', NOW);

    expect(result.ok && result.changes.body).toBe('First.\n\nSecond paragraph.\n');
  });

  it('handles an empty existing body', () => {
    const result = append(buildStoredAssertion({ body: '' }), 'New content.', NOW);

    expect(result.ok && result.changes.body).toBe('\n\nNew content.\n');
  });

  it('rejects empty stdin with empty-addition', () => {
    const result = append(buildStoredAssertion(), '', NOW);

    expect(result).toMatchObject({ ok: false, reason: 'empty-addition' });
  });

  it('rejects whitespace-only stdin with empty-addition', () => {
    const result = append(buildStoredAssertion(), '   \n\n  ', NOW);

    expect(result).toMatchObject({ ok: false, reason: 'empty-addition' });
  });
});

import { describe, expect, it } from 'vitest';

import { computeContrastRatio } from '../compute-contrast-ratio.ts';

describe(computeContrastRatio, () => {
  it('computes the reference ratio for black on white', () => {
    expect(computeContrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('returns the same ratio whichever colour comes first', () => {
    expect(computeContrastRatio('#1d2522', '#f4f5f2')).toBe(computeContrastRatio('#f4f5f2', '#1d2522'));
  });

  it('rejects a colour that is not an opaque #rrggbb value', () => {
    expect(() => computeContrastRatio('#fff', '#000000')).toThrow('expected an opaque #rrggbb colour, got #fff');
  });
});

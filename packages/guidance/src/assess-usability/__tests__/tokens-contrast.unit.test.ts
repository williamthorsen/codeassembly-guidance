import { describe, expect, it } from 'vitest';

import { computeContrastRatio } from '../../test-utils/compute-contrast-ratio.ts';
import { CONTRAST_PAIRINGS, THEME_NAMES, THEME_TOKENS } from '../tokens.ts';

describe('usability report colour tokens', () => {
  const cases = THEME_NAMES.flatMap((theme) => CONTRAST_PAIRINGS.map((pairing) => ({ theme, ...pairing })));

  it.each(cases)(
    '$theme: $foreground on $background meets $minimumRatio:1',
    ({ theme, foreground, background, minimumRatio }) => {
      const ratio = computeContrastRatio(THEME_TOKENS[theme][foreground], THEME_TOKENS[theme][background]);

      expect(ratio).toBeGreaterThanOrEqual(minimumRatio);
    },
  );
});

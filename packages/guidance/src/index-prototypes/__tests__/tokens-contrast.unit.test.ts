import { describe, expect, it } from 'vitest';

import { computeContrastRatio } from '../../test-utils/compute-contrast-ratio.ts';
import { BAND_CONTRAST_PAIRINGS, BAND_THEME_NAMES, BAND_THEME_TOKENS } from '../band-styles.ts';
import { CONTRAST_PAIRINGS, THEME_NAMES, THEME_TOKENS } from '../tokens.ts';

describe('index page colour tokens', () => {
  const cases = THEME_NAMES.flatMap((theme) => CONTRAST_PAIRINGS.map((pairing) => ({ theme, ...pairing })));

  it.each(cases)(
    '$theme: $foreground on $background meets $minimumRatio:1',
    ({ theme, foreground, background, minimumRatio }) => {
      const ratio = computeContrastRatio(THEME_TOKENS[theme][foreground], THEME_TOKENS[theme][background]);

      expect(ratio).toBeGreaterThanOrEqual(minimumRatio);
    },
  );
});

describe('demo band colour tokens', () => {
  const cases = BAND_THEME_NAMES.flatMap((theme) => BAND_CONTRAST_PAIRINGS.map((pairing) => ({ theme, ...pairing })));

  it.each(cases)(
    '$theme: $foreground on $background meets $minimumRatio:1',
    ({ theme, foreground, background, minimumRatio }) => {
      const ratio = computeContrastRatio(BAND_THEME_TOKENS[theme][foreground], BAND_THEME_TOKENS[theme][background]);

      expect(ratio).toBeGreaterThanOrEqual(minimumRatio);
    },
  );
});

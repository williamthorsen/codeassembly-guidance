import { describe, expect, it } from 'vitest';

import { computeContrastRatio } from '../../test-utils/compute-contrast-ratio.ts';
import { buildDeliverableStyles, CONTRAST_PAIRS } from '../deliverable-styles.ts';

/** The contrast that WCAG's SC 1.4.3 requires of body text at level AA. */
const MINIMUM_RATIO = 4.5;

describe('deliverable colours', () => {
  it.each(CONTRAST_PAIRS)('$name meets 4.5:1', ({ text, surface }) => {
    expect(computeContrastRatio(text, surface)).toBeGreaterThanOrEqual(MINIMUM_RATIO);
  });
});

describe(buildDeliverableStyles, () => {
  it('states the classification in the footer of every page', () => {
    expect(buildDeliverableStyles('Confidential')).toContain('@bottom-left { content: "Confidential";');
  });

  it('keeps a classification from closing its string or the style element', () => {
    const styles = buildDeliverableStyles('Secret" } </style><script>\nx');

    expect(styles).toContain(String.raw`content: "Secret\" } \3c /style>\3c script> x";`);
  });
});

import { describe, expect, it } from 'vitest';

import { CLIENT_PAGE_STYLES, DETAILED_PAGE_STYLES, renderPrintStyles } from '../page-styles.ts';
import { renderTokenDeclarations, TOKEN_NAMES } from '../tokens.ts';

describe.each([
  ['DETAILED_PAGE_STYLES', DETAILED_PAGE_STYLES],
  ['CLIENT_PAGE_STYLES', CLIENT_PAGE_STYLES],
])('%s', (_name, styles) => {
  it('reads only the tokens that it declares', () => {
    const declared = new Set([...TOKEN_NAMES, 'body', 'mono']);
    const read = new Set(styles.matchAll(/var\(--ur-([\w-]+)\)/g).map((match) => match[1]));

    expect([...read].filter((name) => name === undefined || !declared.has(name))).toEqual([]);
  });

  it('does not load any external resource', () => {
    expect(styles).not.toMatch(/url\(|@import/);
  });
});

describe('CLIENT_PAGE_STYLES', () => {
  const print = /@media print \{([\s\S]*)\}\s*$/.exec(CLIENT_PAGE_STYLES)?.[1] ?? '';

  it('hides every screen-only element in print', () => {
    expect(print).toMatch(/\.screen-only \{ display: none !important; \}/);
  });

  it('prints in the light theme, whatever the screen theme', () => {
    expect(print).toContain(renderTokenDeclarations('light'));
    expect(print).toContain(':root:root:root');
  });
});

describe(renderPrintStyles, () => {
  it("puts the page's own rules inside the print block, after the shared ones", () => {
    const styles = renderPrintStyles('  .card { break-inside: avoid; }');

    expect(styles).toMatch(
      /@media print \{[\s\S]*h2, h3 \{ break-after: avoid; \}[\s\S]*\.card \{ break-inside: avoid; \}\n\}\n$/,
    );
    expect(styles).toContain(renderTokenDeclarations('light'));
  });
});

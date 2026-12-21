import { describe, expect, it } from 'vitest';

import { DRAWER_STYLES, MARKER_STYLES } from '../drawer-styles.ts';
import { TOKEN_NAMES } from '../tokens.ts';

describe.each([
  ['DRAWER_STYLES', DRAWER_STYLES],
  ['MARKER_STYLES', MARKER_STYLES],
])('%s', (_name, styles) => {
  it('reads only the tokens that it declares', () => {
    const declared = new Set([...TOKEN_NAMES, 'body', 'mono']);
    const read = new Set(styles.matchAll(/var\(--ur-([\w-]+)\)/g).map((match) => match[1]));

    expect([...read].filter((name) => name === undefined || !declared.has(name))).toEqual([]);
  });

  it('declares its tokens on the shadow host, not on the document', () => {
    expect(styles).toMatch(/^:host \{ all: initial; \}\n:host \{ --ur-/);
    expect(styles).not.toMatch(/:root|(^|[\s,}])(body|html)[\s,{.:[]/);
  });

  it('does not load any external resource', () => {
    expect(styles).not.toMatch(/url\(|@import/);
  });
});

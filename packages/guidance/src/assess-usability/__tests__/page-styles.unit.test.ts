import { describe, expect, it } from 'vitest';

import { PAGE_STYLES } from '../page-styles.ts';
import { TOKEN_NAMES } from '../tokens.ts';

describe('PAGE_STYLES', () => {
  it('reads only the tokens that it declares', () => {
    const declared = new Set([...TOKEN_NAMES, 'body', 'mono']);
    const read = new Set(PAGE_STYLES.matchAll(/var\(--ur-([\w-]+)\)/g).map((match) => match[1]));

    expect([...read].filter((name) => name === undefined || !declared.has(name))).toEqual([]);
  });

  it('does not load any external resource', () => {
    expect(PAGE_STYLES).not.toMatch(/url\(|@import/);
  });
});

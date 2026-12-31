import { describe, expect, it } from 'vitest';

import { parseAssertionSources } from '../parse-assertion-sources.ts';

const REFERENCE = 'deploy-notes--01JH5Z3V8Q9W2X4Y6Z8A0B2C4D';

describe(parseAssertionSources, () => {
  it('reads a URL as a url source in either layout', () => {
    expect(parseAssertionSources(['https://pnpm.io/workspaces'], 'legacy')).toStrictEqual([
      { url: 'https://pnpm.io/workspaces' },
    ]);
    expect(parseAssertionSources(['https://pnpm.io/workspaces'], 'memex')).toStrictEqual([
      { url: 'https://pnpm.io/workspaces' },
    ]);
  });

  it('keeps every other value as a record entry in a legacy store', () => {
    expect(parseAssertionSources(['#123', '[[source-3f2a]]'], 'legacy')).toStrictEqual([
      { record: '#123' },
      { record: '[[source-3f2a]]' },
    ]);
  });

  it('reads a memex reference, bare or as a link, as the bare record reference', () => {
    expect(parseAssertionSources([`[[${REFERENCE}]]`], 'memex')).toStrictEqual([{ record: REFERENCE }]);
    expect(parseAssertionSources([REFERENCE, `[[${REFERENCE}]]`], 'memex')).toStrictEqual([{ record: REFERENCE }]);
  });

  it('reads any other value as a ref in a memex store', () => {
    expect(parseAssertionSources(['#123', `[[${REFERENCE}|alias]]`], 'memex')).toStrictEqual([
      { ref: '#123' },
      { ref: `[[${REFERENCE}|alias]]` },
    ]);
  });

  it('drops a repeated value', () => {
    expect(parseAssertionSources(['#1', '#2', '#1'], 'memex')).toStrictEqual([{ ref: '#1' }, { ref: '#2' }]);
  });
});

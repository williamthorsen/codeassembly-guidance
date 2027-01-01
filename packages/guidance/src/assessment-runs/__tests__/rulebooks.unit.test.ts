import { describe, expect, it } from 'vitest';

import { parseRulebookMarkers } from '../rulebooks.ts';

describe(parseRulebookMarkers, () => {
  it('returns every rulebook in a file, with its version or null', () => {
    const text = [
      '<!-- rulebook:cli-conventions -->',
      '<!-- rulebook-version: 12 -->',
      '## CLI conventions',
      '<!-- rulebook:shell-conventions -->',
      '## Shell conventions',
    ].join('\n');
    expect(parseRulebookMarkers(text)).toEqual([
      { slug: 'cli-conventions', version: '12' },
      { slug: 'shell-conventions', version: null },
    ]);
  });

  it('reads the slug marker of a rulebook delivered as a skill', () => {
    const text = [
      '<!-- codeassembly-rulebook:cli-conventions -->',
      '<!-- rulebook-version: 8 -->',
      '# CLI conventions',
    ].join('\n');
    expect(parseRulebookMarkers(text)).toEqual([{ slug: 'cli-conventions', version: '8' }]);
  });

  it('returns nothing for a file without a marker, including a closing marker alone', () => {
    expect(parseRulebookMarkers('# Testing conventions\n<!-- /rulebook:cli-conventions -->\n')).toEqual([]);
  });
});

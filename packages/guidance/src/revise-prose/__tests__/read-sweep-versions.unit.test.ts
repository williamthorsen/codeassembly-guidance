import { describe, expect, it } from 'vitest';

import { readSweepVersions } from '../read-sweep-versions.ts';

/** A deployed skill document: prose quoting the markers, the plain-speech section, and three filled blocks. */
const DEPLOYED = [
  '# Revise prose',
  '',
  '- **The `plain-speech` unit** is at the version that the `<!-- unit-version: plain-speech <version> -->` marker names.',
  '- A marker that reads `<!-- rule: <id> -->` declares a rule without a sweep version.',
  '',
  '<!-- unit-version: plain-speech 9 -->',
  '',
  '<!-- rule: negative-quantifier 2 -->',
  '<!-- rule: overused-word 1 -->',
  '<!-- rule: unversioned-calibration -->',
  '',
  '<!-- rulebook:williamthorsen-comment-preferences -->',
  '<!-- rulebook-version: 4 -->',
  '<!-- rule: doc-descriptions 1 -->',
  '<!-- rule: inline-comments -->',
  '<!-- /rulebook:williamthorsen-comment-preferences -->',
  '<!-- rulebook:unversioned-preferences -->',
  '## Unversioned preferences',
  '<!-- rule: ignored 3 -->',
  '<!-- /rulebook:unversioned-preferences -->',
  '<!-- rulebook:williamthorsen-writing-preferences -->',
  '<!-- rulebook-version: 14 -->',
  '<!-- rule: where 2 -->',
  '<!-- /rulebook:williamthorsen-writing-preferences -->',
  '',
].join('\n');

describe(readSweepVersions, () => {
  it('reads the units and the versioned rules that step 1 of the skill declares', () => {
    const { units, rules } = readSweepVersions(DEPLOYED);

    expect(units).toStrictEqual(
      new Map([
        ['plain-speech', '9'],
        ['williamthorsen-comment-preferences', '4'],
        ['williamthorsen-writing-preferences', '14'],
      ]),
    );
    expect(rules).toStrictEqual([
      { rule: 'plain-speech', unit: 'plain-speech', version: '9' },
      { rule: 'negative-quantifier', unit: 'plain-speech', version: '2' },
      { rule: 'overused-word', unit: 'plain-speech', version: '1' },
      { rule: 'doc-descriptions', unit: 'williamthorsen-comment-preferences', version: '1' },
      { rule: 'where', unit: 'williamthorsen-writing-preferences', version: '2' },
    ]);
  });

  it('treats a block whose version line does not follow its opening line as not a unit', () => {
    const text = [
      '<!-- rulebook:late-version -->',
      '## Late version',
      '<!-- rulebook-version: 2 -->',
      '<!-- rule: so 1 -->',
      '<!-- /rulebook:late-version -->',
    ].join('\n');

    expect(readSweepVersions(text)).toStrictEqual({ units: new Map(), rules: [] });
  });

  it('leaves out a rule marker outside every block when the document does not declare plain-speech', () => {
    expect(readSweepVersions('<!-- rule: so 1 -->\n')).toStrictEqual({ units: new Map(), rules: [] });
  });
});

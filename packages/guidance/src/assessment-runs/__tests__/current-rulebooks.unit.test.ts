import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { readCurrentRulebookVersions } from '../current-rulebooks.ts';

describe(readCurrentRulebookVersions, () => {
  it('reads the markers of CLAUDE.md and every SKILL.md, keeping the first version of a slug', () => {
    const harness = makeScratchDir('current-rulebooks-');
    writeFileSync(
      path.join(harness, 'CLAUDE.md'),
      '<!-- rulebook:cli-conventions -->\n<!-- rulebook-version: 12 -->\n',
    );
    writeSkill(
      harness,
      'consult-a',
      '<!-- codeassembly-rulebook:shell-conventions -->\n<!-- rulebook-version: 4 -->\n',
    );
    writeSkill(harness, 'consult-b', '<!-- codeassembly-rulebook:cli-conventions -->\n<!-- rulebook-version: 9 -->\n');
    writeSkill(harness, 'consult-c', '<!-- codeassembly-rulebook:unversioned -->\n');

    expect(readCurrentRulebookVersions(harness)).toEqual(
      new Map([
        ['cli-conventions', '12'],
        ['shell-conventions', '4'],
        ['unversioned', null],
      ]),
    );
  });

  it('returns nothing for an empty harness', () => {
    expect(readCurrentRulebookVersions(makeScratchDir('current-rulebooks-')).size).toBe(0);
  });
});

// region | Helpers

function writeSkill(harness: string, name: string, text: string): void {
  mkdirSync(path.join(harness, 'skills', name), { recursive: true });
  writeFileSync(path.join(harness, 'skills', name, 'SKILL.md'), text);
}

// endregion | Helpers

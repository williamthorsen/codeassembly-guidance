import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { findConductSource } from '../find-conduct-source.ts';

describe(findConductSource, () => {
  let home: string;

  beforeEach(() => {
    home = makeScratchDir('client-clone-sources-');
    mkdirSync(path.join(home, '.agents'));
  });

  it('returns the source whose content contains the collection, resolving `~` and relative paths', () => {
    provideCollection(path.join(home, 'repos', 'guidance', 'content'));
    declare('codeassembly.yaml', 'sources:\n  - name: personal\n    path: ./content\n');
    declare('codeassembly.local.yaml', 'sources:\n  - name: guidance\n    path: ~/repos/guidance/content\n');

    expect(findConductSource(home)).toStrictEqual({
      name: 'guidance',
      path: path.join(home, 'repos', 'guidance', 'content'),
    });
  });

  it('prefers the machine-local entry of a source that both declarations name', () => {
    provideCollection(path.join(home, 'live'));
    declare('codeassembly.yaml', 'sources:\n  - name: guidance\n    path: ~/main\n');
    declare('codeassembly.local.yaml', 'sources:\n  - name: guidance\n    path: ~/live\n');

    expect(findConductSource(home)?.path).toBe(path.join(home, 'live'));
  });

  it('returns undefined when no declared source provides the collection', () => {
    declare('codeassembly.yaml', 'sources:\n  - name: guidance\n    path: ~/old\n');

    expect(findConductSource(home)).toBeUndefined();
  });

  function declare(file: string, text: string): void {
    writeFileSync(path.join(home, '.agents', file), text);
  }
});

// region | Helpers

function provideCollection(contentRoot: string): void {
  mkdirSync(path.join(contentRoot, 'collections'), { recursive: true });
  writeFileSync(path.join(contentRoot, 'collections', 'client-engagement.md'), '');
}

// endregion | Helpers

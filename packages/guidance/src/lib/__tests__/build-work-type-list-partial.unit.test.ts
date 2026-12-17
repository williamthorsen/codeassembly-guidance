import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { CanonicalTaxonomy, CanonicalWorkTypeEntry } from '@williamthorsen/change-grammar';
import { beforeEach, describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { buildWorkTypeListPartial, checkWorkTypeListPartial } from '../build-work-type-list-partial.ts';

describe(buildWorkTypeListPartial, () => {
  it('groups the types under one heading per tier, in tier order, and marks the types that admit `!`', () => {
    const partial = buildWorkTypeListPartial(
      makeTaxonomy(
        ['public', 'process'],
        [
          makeEntry({ key: 'docs', tier: 'process', breakingPolicy: 'forbidden', description: 'Docs.' }),
          makeEntry({ key: 'feat', tier: 'public', breakingPolicy: 'optional', description: 'Feature.' }),
          makeEntry({ key: 'fix', tier: 'public', breakingPolicy: 'optional', description: 'Fix.' }),
        ],
      ),
    );

    expect(partial.split('\n').filter((line) => line.startsWith('### ') || line.startsWith('- '))).toStrictEqual([
      '### Public tier',
      '- `feat` (✨ Feat, **`!` allowed**): Feature.',
      '- `fix` (✨ Fix, **`!` allowed**): Fix.',
      '### Process tier',
      '- `docs` (✨ Docs): Docs.',
    ]);
    expect(partial.endsWith('\n')).toBe(true);
  });

  it('throws on a tier without a description', () => {
    expect(() => buildWorkTypeListPartial(makeTaxonomy(['vendor'], []))).toThrow('Tier "vendor"');
  });
});

describe(checkWorkTypeListPartial, () => {
  let filePath: string;

  beforeEach(() => {
    filePath = path.join(makeScratchDir('work-type-list-'), 'work-type-list.md');
  });

  it('reports a file that matches the rendered partial as current', async () => {
    await writeFile(filePath, buildWorkTypeListPartial(), 'utf8');

    expect(await checkWorkTypeListPartial(filePath)).toBe('current');
  });

  it('reports a file that differs as stale', async () => {
    await writeFile(filePath, '### Public tier\n', 'utf8');

    expect(await checkWorkTypeListPartial(filePath)).toBe('stale');
  });

  it('reports an absent file as missing', async () => {
    expect(await checkWorkTypeListPartial(filePath)).toBe('missing');
  });
});

// region | Helpers

/** Builds a work-type entry whose unread fields take placeholder values. */
function makeEntry(
  fields: Pick<CanonicalWorkTypeEntry, 'breakingPolicy' | 'description' | 'key' | 'tier'>,
): CanonicalWorkTypeEntry {
  return { aliases: [], emoji: '✨', label: capitalize(fields.key), trackerLabel: fields.key, ...fields };
}

/** Builds a taxonomy from its tiers and types. */
function makeTaxonomy(tiers: string[], types: CanonicalWorkTypeEntry[]): CanonicalTaxonomy {
  return { markers: { breaking: { emoji: '', label: 'Breaking' } }, tiers, types, version: '1' };
}

/** Uppercases the first character of `text`. */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// endregion | Helpers

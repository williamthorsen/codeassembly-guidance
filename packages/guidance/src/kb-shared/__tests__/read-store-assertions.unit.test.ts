import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { NewAssertion } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { createKbStoreFixture, writeUnmappableAssertion } from '../../test-utils/create-kb-store-fixture.ts';
import { readStoreAssertions } from '../read-store-assertions.ts';

const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

describe.each(LAYOUTS)('readStoreAssertions in a %s store', (layout) => {
  it('returns each assertion with its absolute and store-relative paths', async () => {
    const fixture = await createKbStoreFixture({
      layout,
      records: [{ key: 'note', kind: 'assertion', folder: 'domain', assertion: buildAssertion('A note') }],
    });

    const result = await readStoreAssertions({ storePath: fixture.root });

    expect(result.layout).toBe(layout);
    expect(result.assertions.map((assertion) => assertion.title)).toStrictEqual(['A note']);
    const [assertion] = result.assertions;
    expect(assertion?.path).toBe(fixture.paths.get('note'));
    expect(assertion?.relativePath.startsWith(`${result.assertionsDir}/domain/`)).toBe(true);
    expect(result.problems).toStrictEqual([]);
  });
});

// A memex store does not list a file without frontmatter as an assertion; `kb check` reports it instead.
describe('readStoreAssertions in a legacy store', () => {
  it('reports an unmappable assertion file by its absolute and store-relative paths', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: [] });
    const brokenPath = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const result = await readStoreAssertions({ storePath: fixture.root });

    expect(result.assertions).toStrictEqual([]);
    expect(result.problems.map((problem) => problem.path)).toStrictEqual([brokenPath]);
    expect(join(fixture.root, result.problems[0]?.relativePath ?? '')).toBe(brokenPath);
    expect(result.problems[0]?.errors.length).toBeGreaterThan(0);
  });
});

// region | Helpers

/** Builds an assertion with the given title. */
function buildAssertion(title: string): NewAssertion {
  return {
    title,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    tags: ['topic'],
    addressedBy: [],
    extra: {},
    body: '\nBody.\n',
  };
}

// endregion | Helpers

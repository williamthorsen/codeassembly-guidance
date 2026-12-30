import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { parseNote } from '@williamthorsen/kb/frontmatter';
import type { StoreLayout } from '@williamthorsen/kb/layout';
import { type NewAssertion, updateAssertion } from '@williamthorsen/kb/store';
import { describe, expect, it } from 'vitest';

import { searchNotes } from '../../kb-search/search.ts';
import type { SearchedStore } from '../../kb-search/types.ts';
import { buildRecallStub } from '../../test-utils/build-recall-stub.ts';
import {
  createKbStoreFixture,
  type KbFixtureRecord,
  type KbStoreFixture,
} from '../../test-utils/create-kb-store-fixture.ts';
import { type AssertionSearchHit, normalizeHits } from '../normalize.ts';
import type { AssertionCandidate } from '../types.ts';

// The vault fixtures are stored with the shared search primitive; the normalize-specific notes stay local.
const SEARCH_FIXTURES = join(import.meta.dirname, '..', '..', 'kb-search', '__tests__', 'fixtures');
const NOTES_VAULT = join(SEARCH_FIXTURES, 'notes-vault');
const NORMALIZE = join(import.meta.dirname, 'fixtures', 'normalize');
// A fixed clock so that freshness ages are deterministic across test runs.
const NOW = new Date('2026-05-01T00:00:00Z');
const NO_STORES = new Map<string, SearchedStore>();
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

// A chain of three versions of one assertion: `v1` is superseded by `v2`, which is superseded by `v3`.
const CHAIN: readonly KbFixtureRecord[] = [
  { key: 'v1', kind: 'assertion', folder: 'deploy', assertion: buildAssertion('Deploy guide', '2026-04-11') },
  { key: 'v2', kind: 'assertion', folder: 'deploy', supersedes: 'v1', assertion: buildAssertion('Deploy guide v2') },
  { key: 'v3', kind: 'assertion', folder: null, supersedes: 'v2', assertion: buildAssertion('Deploy guide v3') },
];

describe(normalizeHits, () => {
  it('projects a well-formed note onto a candidate with its frontmatter fields', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NOTES_VAULT, 'new-guide.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      title: 'Current deployment guide',
      diataxis: 'howto',
      tags: ['deploy', 'stable'],
    });
  });

  it('computes last-verified age in whole days against now', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NOTES_VAULT, 'new-guide.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    // 2026-04-15 to 2026-05-01 is 16 days.
    expect(candidates[0]?.lastVerifiedAgeDays).toBe(16);
  });

  it('reports a null last-verified age when the field is absent', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NOTES_VAULT, 'streams.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.lastVerifiedAgeDays).toBeNull();
  });

  it('reports a null last-verified age when the field is not a parseable date', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NORMALIZE, 'unparseable-date.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.lastVerifiedAgeDays).toBeNull();
  });

  it('follows a multi-hop superseded-by chain to the canonical successor', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NOTES_VAULT, 'old-guide.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.supersession).toEqual({
      superseded: true,
      canonicalPath: join(NOTES_VAULT, 'new-guide.md'),
    });
  });

  it('reports superseded: false for a note without a successor', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NOTES_VAULT, 'new-guide.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.supersession).toEqual({ superseded: false, canonicalPath: null });
  });

  it('terminates a superseded-by cycle and reports it in a diagnostic', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NORMALIZE, 'cycle-a.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.supersession.superseded).toBe(true);
    expect(candidates[0]?.supersession.diagnostic).toMatch(/cycle/);
  });

  it('reports a dangling superseded-by target with a null canonical path', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NORMALIZE, 'dangling.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.supersession).toMatchObject({ superseded: true, canonicalPath: null });
    expect(candidates[0]?.supersession.diagnostic).toMatch(/not readable/);
  });

  it('degrades a malformed-frontmatter note to a low-signal candidate', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NORMALIZE, 'malformed.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.diataxis).toBeNull();
    expect(candidates[0]?.title).toBe('malformed.md');
    expect(candidates[0]?.diagnostic).toMatch(/malformed/);
  });
});

describe.each(LAYOUTS)('normalizeHits for a record in a %s store', (layout) => {
  it('projects the record and follows a two-hop chain to its canonical successor', async () => {
    const fixture = await createKbStoreFixture({ layout, records: CHAIN });

    const candidates = await normalizeFixture(fixture, ['v1', 'v3']);

    expect(candidates.map((candidate) => summarizeCandidate(fixture, candidate))).toEqual([
      {
        key: 'v1',
        title: 'Deploy guide',
        diataxis: 'howto',
        tags: ['deploy'],
        lastVerifiedAgeDays: 20,
        addressedBy: ['#7'],
        kbName: null,
        supersession: { superseded: true, canonicalPath: 'v3' },
      },
      {
        key: 'v3',
        title: 'Deploy guide v3',
        diataxis: 'howto',
        tags: ['deploy'],
        lastVerifiedAgeDays: null,
        addressedBy: ['#7'],
        kbName: null,
        supersession: { superseded: false, canonicalPath: null },
      },
    ]);
  });
});

describe('normalizeHits for a record in a legacy store', () => {
  it('terminates a superseded-by cycle and reports it in a diagnostic', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: CHAIN.slice(0, 2) });
    const result = await updateAssertion({
      root: fixture.root,
      path: relative(fixture.root, requirePath(fixture, 'v2')),
      changes: { extra: { 'superseded-by': relative(fixture.root, requirePath(fixture, 'v1')) } },
    });
    expect(result.ok).toBe(true);

    const [candidate] = await normalizeFixture(fixture, ['v1']);

    expect(candidate?.supersession).toEqual({
      superseded: true,
      canonicalPath: requirePath(fixture, 'v2'),
      diagnostic: `superseded-by cycle at ${requirePath(fixture, 'v1')}`,
    });
  });

  it('reports a successor that is not in the store with the furthest successor reached', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: CHAIN });
    await rm(requirePath(fixture, 'v3'));

    const [candidate] = await normalizeFixture(fixture, ['v1']);

    expect(candidate?.supersession).toEqual({
      superseded: true,
      canonicalPath: requirePath(fixture, 'v2'),
      diagnostic: `superseded-by target not readable: ${requirePath(fixture, 'v3')}`,
    });
  });

  it("follows an unlisted note's store-relative superseded-by to the record that it names", async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: CHAIN });
    const target = relative(fixture.root, requirePath(fixture, 'v3'));
    const notePath = join(fixture.root, 'content/_triage/old.md');
    await mkdir(join(fixture.root, 'content/_triage'), { recursive: true });
    await writeFile(notePath, `---\ntitle: An old note\nsuperseded-by: ${target}\n---\n\nBody.\n`);

    const candidates = await normalizeHits({
      hits: [
        {
          hit: { path: notePath, kbName: null, kbPath: fixture.root, snippet: '' },
          kind: 'unlisted',
          note: await parseNote({ path: notePath }),
        },
      ],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.supersession).toEqual({ superseded: true, canonicalPath: requirePath(fixture, 'v3') });
  });
});

describe('normalizeHits addressed-by reporting', () => {
  it("omits addressedBy when the note doesn't declare addressed-by", async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NOTES_VAULT, 'new-guide.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.addressedBy).toBeUndefined();
  });

  it('coerces a scalar addressed-by to a one-element list', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NORMALIZE, 'addressed-by-scalar.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.addressedBy).toEqual(['owner/repo#7']);
  });

  it('drops non-string items from an addressed-by list', async () => {
    const candidates = await normalizeHits({
      hits: [await hitFor(join(NORMALIZE, 'addressed-by-mixed.md'))],
      stores: NO_STORES,
      now: NOW,
    });

    expect(candidates[0]?.addressedBy).toEqual(['#1', '#2']);
  });
});

/** Builds an assertion specification with the fields that the projection reads. */
function buildAssertion(title: string, verifiedAt?: string): NewAssertion {
  return {
    title,
    createdAt: '2026-04-01',
    updatedAt: '2026-04-01',
    ...(verifiedAt !== undefined && { verifiedAt }),
    tags: ['deploy'],
    addressedBy: ['#7'],
    extra: { diataxis: 'howto' },
    body: 'Deploy with the release script.\n',
  };
}

/** Builds an unlisted `SearchHit` for a fixture note by parsing it. */
async function hitFor(path: string): Promise<AssertionSearchHit> {
  return {
    hit: { path, kbName: 'fixtures', kbPath: NOTES_VAULT, snippet: 'snippet text' },
    kind: 'unlisted',
    note: await parseNote({ path }),
  };
}

/** Recalls the fixture records named by `keys` through the search primitive and projects them. */
async function normalizeFixture(fixture: KbStoreFixture, keys: readonly string[]): Promise<AssertionCandidate[]> {
  const search = await searchNotes({
    query: 'anything',
    allKbs: false,
    filters: {},
    startDir: fixture.root,
    home: SEARCH_FIXTURES,
    recall: buildRecallStub({ hits: keys.map((key) => requirePath(fixture, key)) }),
  });
  const hits = search.hits.filter((hit): hit is AssertionSearchHit => hit.kind !== 'observation');
  return normalizeHits({ hits, stores: search.stores, now: NOW });
}

/** Returns the absolute path of the fixture record of `key`. */
function requirePath(fixture: KbStoreFixture, key: string): string {
  const path = fixture.paths.get(key);
  if (path === undefined) throw new Error(`fixture does not contain "${key}"`);
  return path;
}

/** Renders a candidate's layout-independent fields, naming its canonical successor by its fixture key. */
function summarizeCandidate(fixture: KbStoreFixture, candidate: AssertionCandidate) {
  const keyOf = (path: string | null) =>
    [...fixture.paths].find(([, written]) => written === path)?.[0] ??
    (path === null ? null : relative(fixture.root, path));
  const { path, snippet: _snippet, supersession, ...fields } = candidate;
  return {
    ...fields,
    key: keyOf(path),
    supersession: { ...supersession, canonicalPath: keyOf(supersession.canonicalPath) },
  };
}

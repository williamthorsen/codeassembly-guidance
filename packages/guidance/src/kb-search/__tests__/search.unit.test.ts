import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { describe, expect, it, vi } from 'vitest';

import { buildRecallStub } from '../../test-utils/build-recall-stub.ts';
import {
  createKbStoreFixture,
  type KbFixtureRecord,
  type KbStoreFixture,
  writeUnmappableAssertion,
} from '../../test-utils/create-kb-store-fixture.ts';
import type { RecallFn } from '../recall.ts';
import { searchNotes } from '../search.ts';
import type { RecallFilters, SearchHit } from '../types.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const NOTES_VAULT = join(FIXTURES, 'notes-vault');
const VISIBILITY_REGISTRY = join(FIXTURES, 'visibility-registry');
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const RECORDS: readonly KbFixtureRecord[] = [
  {
    key: 'deploy',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Deploying the service',
      createdAt: '2026-04-01',
      updatedAt: '2026-04-01',
      tags: ['deploy', 'node'],
      addressedBy: [],
      extra: { diataxis: 'howto' },
      body: 'Deploy with the release script.\n',
    },
  },
  {
    key: 'hooks',
    kind: 'assertion',
    folder: null,
    assertion: {
      title: 'React hooks',
      createdAt: '2026-04-02',
      updatedAt: '2026-04-02',
      tags: ['react'],
      addressedBy: [],
      extra: { diataxis: 'explanation' },
      body: 'Hooks run on every render.\n',
    },
  },
  {
    key: 'stall',
    kind: 'observation',
    observation: {
      id: '01HZCEVENTAAAAAAAAAAAAAAAA',
      createdAt: '2026-04-10T12:00:00Z',
      title: 'A deploy stalled',
      cwd: '/work/app',
      tags: ['deploy'],
      addressedBy: [],
      extra: { repo: 'owner/app' },
      body: 'The deploy stalled.\n',
    },
  },
];

describe(searchNotes, () => {
  it('returns a note outside the records of a legacy store as an unlisted hit, with its parsed note', async () => {
    const result = await searchNotes({
      query: 'backpressure',
      allKbs: false,
      filters: {},
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [notePath('streams.md')] }),
    });

    const streams = result.hits.find((hit) => hit.hit.path.endsWith('streams.md'));
    expect(streams?.kind).toBe('unlisted');
    expect(streams?.kind === 'unlisted' && streams.note.frontmatter?.recordType).toBe('assertion');
    expect(streams?.kind === 'unlisted' && streams.note.frontmatter?.title).toBe('Working with Node.js streams');
  });

  it('applies the mechanical --diataxis filter, reporting the pre-filter hit count in recalledCount', async () => {
    const result = await searchNotes({
      query: 'deployment',
      allKbs: false,
      filters: { diataxis: 'howto' },
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall: buildRecallStub({
        hits: [notePath('new-guide.md'), notePath('mid-guide.md'), notePath('sub/hooks.md')],
      }),
    });

    expect(
      result.hits.every((hit) => hit.kind === 'unlisted' && hit.note.frontmatter?.extra['diataxis'] === 'howto'),
    ).toBe(true);
    expect(result.hits).toHaveLength(2);
    expect(result.recalledCount).toBe(3);
  });

  it('returns an empty hit list but a positive recalledCount when a filter excludes every match', async () => {
    const result = await searchNotes({
      query: 'backpressure',
      allKbs: false,
      filters: { folder: 'zzz-nonexistent' },
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [notePath('streams.md')] }),
    });

    expect(result.hits).toEqual([]);
    expect(result.recalledCount).toBe(1);
  });

  it('matches --tag through the alias map, keeping a note that carries the canonical tag', async () => {
    const result = await searchNotes({
      query: 'anything',
      allKbs: false,
      filters: { tag: 'Node' },
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [notePath('streams.md'), notePath('sub/hooks.md')] }),
    });

    expect(result.hits.map((hit) => hit.hit.path)).toEqual([notePath('streams.md')]);
  });

  it('drops a note carrying any excluded tag in alias form, counting it in recalledCount', async () => {
    const result = await searchNotes({
      query: 'anything',
      allKbs: false,
      filters: { excludeTags: ['kitchen', 'ReactJS'] },
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [notePath('streams.md'), notePath('sub/hooks.md')] }),
    });

    expect(result.hits.map((hit) => hit.hit.path)).toEqual([notePath('streams.md')]);
    expect(result.recalledCount).toBe(2);
  });

  it('canonicalizes a note tag left in alias form, so that both filters match it', async () => {
    const stale = notePath('content/events/01HZCEVENTQSAAAAAAAAAAAAAA.md');
    const recall = buildRecallStub({ hits: [stale] });
    const search = (filters: RecallFilters) =>
      searchNotes({ query: 'quillfrond', allKbs: false, filters, startDir: NOTES_VAULT, home: FIXTURES, recall });

    expect((await search({ tag: 'obsolete' })).hits).toHaveLength(1);
    expect((await search({ excludeTags: ['obsolete'] })).hits).toEqual([]);
  });

  it('sets an empty-scope diagnostic and recalls nothing for an unregistered store', async () => {
    const recall = vi.fn<RecallFn>(buildRecallStub({ hits: [notePath('streams.md')] }));

    const result = await searchNotes({
      query: 'anything',
      allKbs: false,
      storeName: 'no-such-store',
      filters: {},
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall,
    });

    expect(result.hits).toEqual([]);
    expect(result.scopedKbs).toEqual([]);
    expect(result.emptyScopeDiagnostic).toMatch(/not registered/);
    expect(recall).not.toHaveBeenCalled();
  });

  it('names the private stores that default scope did not search, including an in-scope store whose path is missing', async () => {
    const result = await searchNotes({
      query: 'anything',
      allKbs: false,
      filters: {},
      startDir: VISIBILITY_REGISTRY,
      home: FIXTURES,
      recall: buildRecallStub({ missing: [join(VISIBILITY_REGISTRY, 'stores/missing-vault')] }),
    });

    expect(result.unsearchedPrivateStores.map((store) => store.name)).toEqual([
      'invalid-config-vault',
      'missing-vault',
      'no-config-vault',
      'undeclared-vault',
    ]);
  });

  it('names every registered private store when an unregistered --store empties the scope', async () => {
    const result = await searchNotes({
      query: 'anything',
      allKbs: false,
      storeName: 'no-such-store',
      filters: {},
      startDir: VISIBILITY_REGISTRY,
      home: FIXTURES,
      recall: buildRecallStub(),
    });

    expect(result.unsearchedPrivateStores.map((store) => store.name)).toEqual([
      'invalid-config-vault',
      'missing-vault',
      'no-config-vault',
      'private-vault',
      'undeclared-vault',
    ]);
  });

  it('skips an unreadable note and reports a warning rather than dropping it silently', async () => {
    vi.resetModules();
    void vi.doMock('../../kb-shared/note-helpers.ts', async (importActual) => {
      const actual = await importActual<typeof import('../../kb-shared/note-helpers.ts')>();
      return {
        ...actual,
        parseNoteSafely: (path: string) =>
          path.endsWith('streams.md')
            ? Promise.resolve({ note: null, error: 'simulated read failure' })
            : actual.parseNoteSafely(path),
      };
    });

    const { searchNotes: searchWithUnreadable } = await import('../search.ts');
    const result = await searchWithUnreadable({
      query: 'backpressure',
      allKbs: false,
      filters: {},
      startDir: NOTES_VAULT,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [notePath('streams.md'), notePath('new-guide.md')] }),
    });

    expect(result.hits.some((hit) => hit.hit.path.endsWith('streams.md'))).toBe(false);
    expect(
      result.warnings.some((warning) => warning.includes('streams.md') && warning.includes('could not be read')),
    ).toBe(true);

    vi.doUnmock('../../kb-shared/note-helpers.ts');
    vi.resetModules();
  });
});

describe.each(LAYOUTS)('searchNotes in a %s store', (layout) => {
  it('types each hit through the reader', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });

    const result = await searchFixture({ fixture, keys: ['deploy', 'hooks', 'stall'], filters: {} });

    expect(result.hits.map((hit) => summarizeHit(hit))).toEqual([
      'assertion: Deploying the service',
      'assertion: React hooks',
      'observation: A deploy stalled',
    ]);
    expect(result.recalledCount).toBe(3);
    expect(result.warnings).toEqual([]);
  });

  it.each<[string, RecallFilters, string[]]>([
    ['--diataxis', { diataxis: 'HowTo' }, ['assertion: Deploying the service']],
    ['--tag', { tag: 'deploy' }, ['assertion: Deploying the service', 'observation: A deploy stalled']],
    ['excludeTags', { excludeTags: ['node'] }, ['assertion: React hooks', 'observation: A deploy stalled']],
    ['--folder', { folder: 'ops' }, ['assertion: Deploying the service']],
  ])('applies %s to the records', async (_name, filters, expected) => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });

    const result = await searchFixture({ fixture, keys: ['deploy', 'hooks', 'stall'], filters });

    expect(result.hits.map((hit) => summarizeHit(hit))).toEqual(expected);
    expect(result.recalledCount).toBe(3);
  });

  it('reports a hit on a record file that the reader cannot map as a warning, not as a hit', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const broken = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const result = await searchFixture({ fixture, keys: ['deploy'], extraHits: [broken], filters: {} });

    expect(result.hits.map((hit) => summarizeHit(hit))).toEqual(['assertion: Deploying the service']);
    expect(result.warnings).toEqual([expect.stringMatching(/^record at ".*broken\.md" could not be read: /)]);
  });

  it("exposes the store's layout and every assertion, recalled or not", async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });

    const result = await searchFixture({ fixture, keys: ['stall'], filters: {} });

    const store = result.stores.get(fixture.root);
    expect(store?.layout).toBe(layout);
    expect(store?.assertions.map((assertion) => assertion.title)).toEqual(
      expect.arrayContaining(['Deploying the service', 'React hooks']),
    );
  });
});

describe('searchNotes outside the records', () => {
  it('keeps a legacy note in the note scope that the reader does not list as an unlisted hit', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: RECORDS });
    const triage = await writeNote(join(fixture.root, 'content/_triage/loose.md'), 'title: A loose note');

    const result = await searchFixture({ fixture, keys: [], extraHits: [triage], filters: {} });

    expect(result.hits.map((hit) => summarizeHit(hit))).toEqual(['unlisted: A loose note']);
  });

  it('drops a memex hit outside the records, such as the store README', async () => {
    const fixture = await createKbStoreFixture({ layout: 'memex', records: RECORDS });
    const readme = await writeNote(join(fixture.root, 'notes/readme.md'), 'title: Not a record');

    const result = await searchFixture({ fixture, keys: ['hooks'], extraHits: [readme], filters: {} });

    expect(result.hits.map((hit) => summarizeHit(hit))).toEqual(['assertion: React hooks']);
    expect(result.warnings).toEqual([]);
  });

  it('drops a memex hit on a record of a type that the commands do not recall, without a warning', async () => {
    const fixture = await createKbStoreFixture({ layout: 'memex', records: RECORDS });
    const source = await writeNote(join(fixture.root, 'records/sources/deploy-notes.md'), 'title: Deploy notes');

    const result = await searchFixture({ fixture, keys: ['hooks'], extraHits: [source], filters: {} });

    expect(result.hits.map((hit) => summarizeHit(hit))).toEqual(['assertion: React hooks']);
    expect(result.warnings).toEqual([]);
  });

  it('warns about a store that the reader cannot open and drops its hits', async () => {
    const fixture = await createKbStoreFixture({ layout: 'memex', records: RECORDS });
    await writeFile(join(fixture.root, 'store.yaml'), 'spec-version: [\n');

    const result = await searchFixture({ fixture, keys: ['hooks'], filters: {} });

    expect(result.hits).toEqual([]);
    expect(result.warnings).toEqual([expect.stringMatching(/^discovered KB at .* could not be read: /)]);
  });
});

/** Resolves a note's vault-relative name to its absolute path in the shared fixture vault. */
function notePath(name: string): string {
  return join(NOTES_VAULT, name);
}

/** Searches a store fixture, recalling the records named by `keys` and the files in `extraHits`. */
function searchFixture(input: {
  fixture: KbStoreFixture;
  keys: readonly string[];
  extraHits?: readonly string[];
  filters: RecallFilters;
}) {
  const recalled = input.keys.map((key) => {
    const path = input.fixture.paths.get(key);
    if (path === undefined) throw new Error(`fixture does not contain "${key}"`);
    return path;
  });
  return searchNotes({
    query: 'anything',
    allKbs: false,
    filters: input.filters,
    startDir: input.fixture.root,
    home: FIXTURES,
    recall: buildRecallStub({ hits: [...recalled, ...(input.extraHits ?? [])] }),
  });
}

/** Renders a hit as its kind and title, for comparing results across layouts. */
function summarizeHit(hit: SearchHit): string {
  const title = hit.kind === 'unlisted' ? hit.note.frontmatter?.title : hit.record.title;
  return `${hit.kind}: ${title ?? ''}`;
}

/** Writes a Markdown note with the given frontmatter lines and returns its path. */
async function writeNote(path: string, frontmatter: string): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `---\n${frontmatter}\n---\n\nBody.\n`);
  return path;
}

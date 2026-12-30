import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import { describe, expect, it } from 'vitest';

import { buildRecallStub } from '../../test-utils/build-recall-stub.ts';
import {
  createKbStoreFixture,
  type KbFixtureRecord,
  type KbStoreFixture,
  writeUnmappableAssertion,
} from '../../test-utils/create-kb-store-fixture.ts';
import { parseArgs, runRetrieve } from '../cli.ts';

// The vault and registry fixtures are stored with the shared search primitive (kb-search), which owns scope and recall;
// the retrieve command's integration tests reuse them.
const FIXTURES = join(import.meta.dirname, '..', '..', 'kb-search', '__tests__', 'fixtures');
const NOTES_VAULT = join(FIXTURES, 'notes-vault');
const VISIBILITY_REGISTRY = join(FIXTURES, 'visibility-registry');
const MALFORMED_NO_KB = join(FIXTURES, 'no-kb.malformed');
const MALFORMED_REGISTRY = join(FIXTURES, 'registry.malformed');
const DEAD_PATH_REGISTRY = join(FIXTURES, 'dead-path-registry');
const MIXED_REGISTRY = join(FIXTURES, 'mixed-registry');
const CUSTOM_SCHEMA_VAULT = join(FIXTURES, 'custom-schema-vault');
const INVALID_SCHEMA_VAULT = join(FIXTURES, 'invalid-schema-vault');
const MULTI_SCHEMA_REGISTRY = join(FIXTURES, 'multi-schema-registry');
const SCOPED_VAULT = join(FIXTURES, 'scoped-vault');
const DEFAULT_SCOPE_VAULT = join(FIXTURES, 'default-scope-vault');
const INVALID_CONFIG_VAULT = join(FIXTURES, 'invalid-config-vault');
const NOW = new Date('2026-05-01T00:00:00Z');
const LAYOUTS: readonly StoreLayout[] = ['legacy', 'memex'];

const RECORDS: readonly KbFixtureRecord[] = [
  {
    key: 'old',
    kind: 'assertion',
    folder: 'ops',
    assertion: {
      title: 'Deploy guide',
      createdAt: '2026-04-01',
      updatedAt: '2026-04-01',
      verifiedAt: '2026-04-21',
      tags: ['deploy'],
      addressedBy: [],
      extra: { diataxis: 'howto' },
      body: 'Deploy with the old script.\n',
    },
  },
  {
    key: 'new',
    kind: 'assertion',
    folder: 'ops',
    supersedes: 'old',
    assertion: {
      title: 'Deploy guide, revised',
      createdAt: '2026-04-25',
      updatedAt: '2026-04-25',
      tags: ['deploy'],
      addressedBy: ['#9'],
      extra: { diataxis: 'howto' },
      body: 'Deploy with the release script.\n',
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
      extra: {},
      body: 'The deploy stalled.\n',
    },
  },
];

describe(parseArgs, () => {
  it('joins non-flag tokens into the query', () => {
    expect(parseArgs(['node', 'streams']).query).toBe('node streams');
  });

  it('recognizes the --all-kbs flag', () => {
    expect(parseArgs(['query', '--all-kbs']).allKbs).toBe(true);
  });

  it('parses a --diataxis filter given as a separate value', () => {
    expect(parseArgs(['query', '--diataxis', 'howto']).filters.diataxis).toBe('howto');
  });

  it('parses a --tag filter given with an inline value', () => {
    expect(parseArgs(['query', '--tag=streams']).filters.tag).toBe('streams');
  });

  it('parses --folder alongside the query', () => {
    const parsed = parseArgs(['react', 'hooks', '--folder', 'sub']);

    expect(parsed.query).toBe('react hooks');
    expect(parsed.filters.folder).toBe('sub');
  });

  it('throws when a value-bearing flag is given without a value', () => {
    expect(() => parseArgs(['query', '--diataxis'])).toThrow(/--diataxis requires a value/);
  });

  it('throws when a value-bearing flag has an empty inline value', () => {
    expect(() => parseArgs(['query', '--diataxis='])).toThrow(/--diataxis requires a value/);
  });

  it('throws on an unknown flag', () => {
    expect(() => parseArgs(['query', '--bogus'])).toThrow(/unknown flag/);
  });

  it('rejects the retired --type flag as unknown', () => {
    expect(() => parseArgs(['query', '--type', 'howto'])).toThrow(/unknown flag/);
  });

  it('parses --store as the store-scope name', () => {
    expect(parseArgs(['query', '--store', 'codeassembly']).storeName).toBe('codeassembly');
  });

  it('parses --kb as an alias for the store-scope name', () => {
    expect(parseArgs(['query', '--kb=codeassembly']).storeName).toBe('codeassembly');
  });

  it('leaves storeName null when argv does not include a store flag', () => {
    expect(parseArgs(['query']).storeName).toBeNull();
  });

  it('throws when --store is given without a value', () => {
    expect(() => parseArgs(['query', '--store'])).toThrow(/--store requires a value/);
  });

  it('binds an inline =value verbatim even when it begins with --', () => {
    expect(parseArgs(['query', '--tag=--odd-tag']).filters.tag).toBe('--odd-tag');
  });

  it('returns an empty query for empty argv', () => {
    expect(parseArgs([]).query).toBe('');
  });

  it('leaves allKbs false for empty argv', () => {
    expect(parseArgs([]).allKbs).toBe(false);
  });
});

describe(runRetrieve, () => {
  it('names the private stores that the recall did not search', async () => {
    const result = await runRetrieve({
      argv: ['anything'],
      startDir: VISIBILITY_REGISTRY,
      now: NOW,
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

  it('names the private stores in an empty-scope result', async () => {
    const result = await runRetrieve({
      argv: ['anything', '--store', 'no-such-store'],
      startDir: VISIBILITY_REGISTRY,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub(),
    });

    expect(result.diagnostic).toMatch(/not registered/);
    expect(result.unsearchedPrivateStores.map((store) => store.name)).toContain('private-vault');
  });

  it('returns a candidate table for a matching query', async () => {
    const result = await runRetrieve({
      argv: ['backpressure'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(NOTES_VAULT, 'streams.md')] }),
    });

    expect(result.candidates.map((candidate) => candidate.title)).toContain('Working with Node.js streams');
    expect(result.diagnostic).toBeUndefined();
  });

  it('excludes an event record from the assertion candidate table, directing the reader to event recall', async () => {
    const result = await runRetrieve({
      argv: ['phantomwidget'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [eventNote('01HZCEVENTAAAAAAAAAAAAAAAA.md')] }),
    });

    expect(result.candidates).toEqual([]);
    expect(result.diagnostic).toMatch(/kb-retrieve-events/);
  });

  it('returns a note without a recordType as a degraded candidate via the transitional tolerance', async () => {
    const result = await runRetrieve({
      argv: ['untypedquux'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(NOTES_VAULT, 'legacy-untyped.md')] }),
    });

    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.title).toBe('A legacy note without a record type');
    expect(result.candidates[0]?.diagnostic).toMatch(/does not declare a recordType/);
  });

  it('applies the --diataxis filter to the candidate table', async () => {
    const result = await runRetrieve({
      argv: ['deployment', '--diataxis', 'howto'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      // hooks.md is diataxis: reference, so the filter has something to exclude.
      recall: buildRecallStub({
        hits: [
          join(NOTES_VAULT, 'new-guide.md'),
          join(NOTES_VAULT, 'mid-guide.md'),
          join(NOTES_VAULT, 'sub', 'hooks.md'),
        ],
      }),
    });

    expect(result.candidates.every((candidate) => candidate.diataxis === 'howto')).toBe(true);
    expect(result.candidates).toHaveLength(2);
  });

  it('reports a diagnostic and an empty candidate list when nothing matches', async () => {
    const result = await runRetrieve({
      argv: ['zzzznomatch'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub(),
    });

    expect(result.candidates).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.diagnostic).toBe('the query did not match any notes');
  });

  it('distinguishes filtered-out matches from a no-hit query in the diagnostic', async () => {
    const result = await runRetrieve({
      argv: ['backpressure', '--folder', 'zzz-nonexistent'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(NOTES_VAULT, 'streams.md')] }),
    });

    expect(result.candidates).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.diagnostic).toBe('all matches were filtered out');
  });

  it('reports a diagnostic when a registry does not configure a knowledge base and discovery does not find one', async () => {
    const result = await runRetrieve({
      argv: ['anything'],
      startDir: '/',
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub(),
    });

    expect(result.scopedKbs).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.diagnostic).toBe('no knowledge base configured or discovered');
  });

  it('reports an unregistered-store diagnostic when --store does not name a registry entry', async () => {
    const result = await runRetrieve({
      argv: ['anything', '--store', 'no-such-store'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub(),
    });

    expect(result.scopedKbs).toEqual([]);
    expect(result.diagnostic).toBe('store "no-such-store" is not registered in kb.yaml');
  });

  it('reports a diagnostic when the query is blank', async () => {
    const result = await runRetrieve({
      argv: ['--all-kbs'],
      startDir: NOTES_VAULT,
      now: NOW,
      recall: buildRecallStub(),
    });

    expect(result.candidates).toEqual([]);
    expect(result.diagnostic).toBe('no query provided');
  });

  it('names the registry defect in warnings and diagnostic when a malformed registry is the only KB', async () => {
    const result = await runRetrieve({
      argv: ['anything'],
      startDir: MALFORMED_NO_KB,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub(),
    });

    expect(result.candidates).toEqual([]);
    expect(result.scopedKbs).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/^registry invalid: /);
    expect(result.diagnostic).toMatch(/^registry invalid: /);
  });

  it('returns candidates while still warning about a malformed registry alongside a discovered KB', async () => {
    const result = await runRetrieve({
      argv: ['zarquon'],
      startDir: MALFORMED_REGISTRY,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(MALFORMED_REGISTRY, 'searchable-note.md')] }),
    });

    expect(result.candidates).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/^registry invalid: /);
    expect(result.diagnostic).toBeUndefined();
  });

  it('warns about a dead-path entry that is the only KB and excludes it from scopedKbs', async () => {
    const ghostPath = join(DEAD_PATH_REGISTRY, '.agents', 'no-such-kb-directory');
    const result = await runRetrieve({
      argv: ['anything'],
      startDir: DEAD_PATH_REGISTRY,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ missing: [ghostPath] }),
    });

    expect(result.candidates).toEqual([]);
    expect(result.scopedKbs).toEqual([]);
    expect(result.warnings).toEqual([`registry KB "ghost-vault" path does not exist: ${ghostPath}`]);
    expect(result.diagnostic).toBe('the query did not match any notes');
  });

  it('returns candidates while warning about a dead-path entry alongside a live KB', async () => {
    const ghostPath = join(MIXED_REGISTRY, '.agents', 'no-such-kb-directory');
    const result = await runRetrieve({
      argv: ['backpressure', '--all-kbs'],
      startDir: MIXED_REGISTRY,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(NOTES_VAULT, 'streams.md')], missing: [ghostPath] }),
    });

    expect(result.candidates).toHaveLength(1);
    expect(result.warnings).toEqual([`registry KB "ghost-vault" path does not exist: ${ghostPath}`]);
    expect(result.diagnostic).toBeUndefined();
  });

  it('keeps warnings empty when a registry is not configured and a discovered KB is searched', async () => {
    const result = await runRetrieve({
      argv: ['backpressure'],
      startDir: NOTES_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(NOTES_VAULT, 'streams.md')] }),
    });

    expect(result.candidates).toHaveLength(1);
    expect(result.warnings).toEqual([]);
  });

  it('excludes a custom non-assertion record type from the assertion candidate table', async () => {
    const result = await runRetrieve({
      argv: ['phantomtimer'],
      startDir: CUSTOM_SCHEMA_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(CUSTOM_SCHEMA_VAULT, 'insight-note.md')] }),
    });

    // `insight-note` declares `recordType: insight`.
    expect(result.candidates).toEqual([]);
    expect(result.diagnostic).toMatch(/none are assertions/);
    expect(result.warnings).toEqual([]);
  });

  it('leaves an invalid store schema inert: It no longer affects recall or warns', async () => {
    const result = await runRetrieve({
      argv: ['brokenschema'],
      startDir: INVALID_SCHEMA_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(INVALID_SCHEMA_VAULT, 'plain-note.md')] }),
    });

    expect(result.candidates).toHaveLength(1);
    expect(result.warnings).toEqual([]);
    // 2026-04-20 to 2026-05-01 is 11 days.
    expect(result.candidates[0]?.lastVerifiedAgeDays).toBe(11);
    expect(result.diagnostic).toBeUndefined();
  });

  it('returns the valid store assertion and excludes non-assertion records in one multi-store search', async () => {
    const result = await runRetrieve({
      argv: ['crossstore', '--all-kbs'],
      startDir: MULTI_SCHEMA_REGISTRY,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({
        hits: [join(CUSTOM_SCHEMA_VAULT, 'insight-note.md'), join(INVALID_SCHEMA_VAULT, 'plain-note.md')],
      }),
    });

    const insight = result.candidates.find((candidate) => candidate.path.includes('insight-note.md'));
    const plain = result.candidates.find((candidate) => candidate.path.includes('plain-note.md'));
    expect(insight).toBeUndefined();
    expect(plain).toBeDefined();
    expect(result.warnings.filter((warning) => /schema invalid/.test(warning))).toHaveLength(0);
  });

  it('recalls only notes inside the configured targets, skipping root and excluded markdown', async () => {
    // scoped-vault's config targets `content/**/*.md` and excludes `content/drafts/**`, so of the three recalled
    // notes only in-scope.md is inside the note set.
    const result = await runRetrieve({
      argv: ['zephyrquux'],
      startDir: SCOPED_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({
        hits: [
          join(SCOPED_VAULT, 'README.md'),
          join(SCOPED_VAULT, 'content', 'drafts', 'excluded.md'),
          join(SCOPED_VAULT, 'content', 'in-scope.md'),
        ],
      }),
    });

    expect(result.candidates.map((candidate) => candidate.path.split('/').at(-1))).toEqual(['in-scope.md']);
    expect(result.warnings).toEqual([]);
  });

  it('scopes to content/ under the default config when the KB does not contain a config.yaml', async () => {
    // Because default-scope-vault does not contain a `.kb/config.yaml`, the default `content/**/*.md` applies:
    // The root README is skipped.
    const result = await runRetrieve({
      argv: ['wibblefrazz'],
      startDir: DEFAULT_SCOPE_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({
        hits: [join(DEFAULT_SCOPE_VAULT, 'README.md'), join(DEFAULT_SCOPE_VAULT, 'content', 'note.md')],
      }),
    });

    expect(result.candidates.map((candidate) => candidate.path.split('/').at(-1))).toEqual(['note.md']);
  });

  it('degrades an invalid config to the default and warns instead of failing the search', async () => {
    const result = await runRetrieve({
      argv: ['splonktastic'],
      startDir: INVALID_CONFIG_VAULT,
      now: NOW,
      home: FIXTURES,
      recall: buildRecallStub({ hits: [join(INVALID_CONFIG_VAULT, 'content', 'note.md')] }),
    });

    expect(result.candidates.map((candidate) => candidate.path.split('/').at(-1))).toEqual(['note.md']);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/config invalid/);
    expect(result.diagnostic).toBeUndefined();
  });
});

describe.each(LAYOUTS)('runRetrieve against a %s store', (layout) => {
  it('returns the assertion records as candidates, resolving supersession, and leaves out the observation', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });

    const result = await retrieveFixture(fixture, ['old', 'new', 'stall']);

    expect(result.candidates.map((candidate) => summarizeCandidate(fixture, candidate))).toEqual([
      {
        key: 'old',
        title: 'Deploy guide',
        diataxis: 'howto',
        tags: ['deploy'],
        lastVerifiedAgeDays: 10,
        supersession: { superseded: true, canonicalPath: 'new' },
      },
      {
        key: 'new',
        title: 'Deploy guide, revised',
        diataxis: 'howto',
        tags: ['deploy'],
        lastVerifiedAgeDays: null,
        addressedBy: ['#9'],
        supersession: { superseded: false, canonicalPath: null },
      },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('reports a record file that the reader cannot map as a warning rather than a candidate', async () => {
    const fixture = await createKbStoreFixture({ layout, records: RECORDS });
    const broken = await writeUnmappableAssertion({ fixture, name: 'broken' });

    const result = await retrieveFixture(fixture, ['new'], [broken]);

    expect(result.candidates.map((candidate) => candidate.title)).toEqual(['Deploy guide, revised']);
    expect(result.warnings).toEqual([expect.stringContaining(`record at "${broken}" could not be read`)]);
  });
});

describe('runRetrieve against a legacy store with notes outside its records', () => {
  it('returns a note in the note scope as a degraded candidate, with or without a recordType', async () => {
    const fixture = await createKbStoreFixture({ layout: 'legacy', records: RECORDS });
    const typed = await writeNote(
      join(fixture.root, 'content/_triage/typed.md'),
      'recordType: assertion\ntitle: Typed',
    );
    const untyped = await writeNote(join(fixture.root, 'content/_triage/untyped.md'), 'title: Untyped');

    const result = await retrieveFixture(fixture, [], [typed, untyped]);

    expect(result.candidates.map(({ title, diagnostic }) => ({ title, diagnostic }))).toEqual([
      { title: 'Typed', diagnostic: undefined },
      { title: 'Untyped', diagnostic: 'note does not declare a recordType; degraded to a low-signal candidate' },
    ]);
  });
});

/** Runs the helper against a store fixture, recalling the records named by `keys` and the files in `extraHits`. */
function retrieveFixture(fixture: KbStoreFixture, keys: readonly string[], extraHits: readonly string[] = []) {
  const recalled = keys.map((key) => {
    const path = fixture.paths.get(key);
    if (path === undefined) throw new Error(`fixture does not contain "${key}"`);
    return path;
  });
  return runRetrieve({
    argv: ['deploy'],
    startDir: fixture.root,
    now: NOW,
    home: FIXTURES,
    recall: buildRecallStub({ hits: [...recalled, ...extraHits] }),
  });
}

/** Renders a candidate's layout-independent fields, naming the candidate and its successor by fixture key. */
function summarizeCandidate(
  fixture: KbStoreFixture,
  candidate: Awaited<ReturnType<typeof runRetrieve>>['candidates'][number],
) {
  const keyOf = (path: string | null) => [...fixture.paths].find(([, written]) => written === path)?.[0] ?? null;
  const { path, snippet: _snippet, kbName: _kbName, supersession, ...fields } = candidate;
  return {
    key: keyOf(path),
    ...fields,
    supersession: { ...supersession, canonicalPath: keyOf(supersession.canonicalPath) },
  };
}

/** Writes a Markdown note with the given frontmatter lines and returns its path. */
async function writeNote(path: string, frontmatter: string): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `---\n${frontmatter}\n---\n\nBody.\n`);
  return path;
}

/** Resolves an event record's filename to its absolute path in the shared fixture vault. */
function eventNote(name: string): string {
  return join(NOTES_VAULT, 'content', 'events', name);
}

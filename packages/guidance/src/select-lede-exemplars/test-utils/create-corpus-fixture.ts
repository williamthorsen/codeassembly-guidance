import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { NewObservation } from '@williamthorsen/kb/store';

import { createKbStoreFixture } from '../../test-utils/create-kb-store-fixture.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { buildTestUlid } from '../../test-utils/seed-feedback-store.ts';

/** The work types declared by the fixture taxonomy, spanning all three tiers so that widening has somewhere to go. */
export const FIXTURE_WORK_TYPES = [
  { key: 'feat', tier: 'public', aliases: ['feature'] },
  { key: 'fix', tier: 'public', aliases: [] },
  { key: 'refactor', tier: 'internal', aliases: [] },
  { key: 'ci', tier: 'process', aliases: [] },
  { key: 'docs', tier: 'process', aliases: [] },
];

/** One decision record to write to a fixture corpus. */
export interface DecisionSpec {
  /** The tail of the record's ULID, written by {@link buildTestUlid}, so that ids order as their tails do. */
  id: string;
  /** Work type as the record's frontmatter spells it, whether a canonical key or a declared alias. */
  type: string;
  capturedAt: string;
  /**
   * Merged lede, written to the section that a revised decision contains; absent leaves the record with the agent lede
   * alone.
   */
  mergedLede?: string;
  /** Author's critique, written to the section that a commented decision contains; absent leaves the record without one. */
  comment?: string;
  /** Scope as the record's frontmatter spells it; `null` leaves the record naming none. */
  scope?: string | null;
  pr?: string;
  /** Tier as the record recorded it; defaults to the tier that the fixture taxonomy declares for `type`. */
  tier?: string;
  /** Rating as the record's frontmatter spells it; absent leaves the record unrated, as one captured earlier is. */
  quality?: string;
  /**
   * Breaking marker as the record's frontmatter holds it, a boolean or a string. Absent leaves the record without the
   * field, as one captured before the marker was recorded is.
   */
  breaking?: boolean | string;
  tags?: readonly string[];
}

/** A temporary corpus: the store, the `_data` directory containing the taxonomy, and a home registering the store. */
export interface CorpusFixture {
  storePath: string;
  dataDir: string;
  /**
   * Isolated home containing a `kb.yaml` that registers the store, so that a test never reads the developer's own
   * registry.
   */
  home: string;
}

/** The agent lede that a fixture record contains, distinct per record so that a test can tell which was selected. */
export function agentLedeFor(id: string): string {
  return `Agent lede of ${id}.`;
}

/**
 * Builds a temporary store of `layout`, legacy by default, with one record per decision spec written through `kb`'s
 * writers, plus a `_data` directory containing the fixture taxonomy and an isolated home registering the store. `files`
 * writes raw content under a legacy store's `content/events/`, for a record whose own shape is the subject of the test;
 * `storeName` registers the store under something other than the name that the helper serves, which is how a test tells
 * a resolved default from an unregistered one.
 */
export async function createCorpusFixture(
  input: {
    layout?: StoreLayout;
    decisions?: readonly DecisionSpec[];
    files?: Readonly<Record<string, string>>;
    storeName?: string;
  } = {},
): Promise<CorpusFixture> {
  const layout = input.layout ?? 'legacy';
  const files = Object.entries(input.files ?? {});
  if (layout !== 'legacy' && files.length > 0) {
    throw new Error('raw record files are written only into a legacy store');
  }
  const fixture = await createKbStoreFixture({
    layout,
    records: (input.decisions ?? []).map((decision) => ({
      key: decision.id,
      kind: 'observation',
      observation: buildDecision(decision),
    })),
  });
  const storePath = fixture.root;
  if (files.length > 0) {
    const eventsDir = join(storePath, 'content', 'events');
    await mkdir(eventsDir, { recursive: true });
    for (const [filename, content] of files) {
      await writeFile(join(eventsDir, filename), content, 'utf8');
    }
  }

  const dataDir = join(makeScratchDir('lede-corpus-data-'), '_data');
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, 'work-types.json'), JSON.stringify({ types: FIXTURE_WORK_TYPES }), 'utf8');

  const home = makeScratchDir('lede-corpus-home-');
  const storeName = input.storeName ?? 'codeassembly';
  await mkdir(join(home, '.agents'), { recursive: true });
  await writeFile(
    join(home, '.agents', 'kb.yaml'),
    `default_kb: ${storeName}\nkbs:\n  ${storeName}:\n    path: ${storePath}\n`,
    'utf8',
  );

  return { storePath, dataDir, home };
}

// region | Helpers

/** Builds a decision observation in the shape written by `capture-lede-decision`. */
function buildDecision(spec: DecisionSpec): NewObservation {
  const tier = spec.tier ?? FIXTURE_WORK_TYPES.find((entry) => entry.key === spec.type)?.tier ?? 'public';
  const tags = spec.tags ?? [
    'lede-decision',
    `type:${spec.type}`,
    spec.mergedLede === undefined ? 'accepted' : 'revised',
  ];
  const sections = [`## Agent lede\n\n${agentLedeFor(spec.id)}`];
  if (spec.mergedLede !== undefined) {
    sections.push(`## Merged lede\n\n${spec.mergedLede}`);
  }
  if (spec.comment !== undefined) {
    sections.push(`## Comment\n\n${spec.comment}`);
  }

  return {
    id: buildTestUlid(spec.id),
    createdAt: spec.capturedAt,
    title: `Lede decision for ${spec.id}`,
    cwd: '/repo',
    tags: [...tags],
    addressedBy: [],
    extra: {
      type: spec.type,
      tier,
      ...(spec.scope !== null && { scope: spec.scope ?? 'agents' }),
      pr: spec.pr ?? '1',
      ...(spec.quality !== undefined && { quality: spec.quality }),
      ...(spec.breaking !== undefined && { breaking: spec.breaking }),
    },
    body: `\n${sections.join('\n\n')}\n`,
  };
}

// endregion | Helpers

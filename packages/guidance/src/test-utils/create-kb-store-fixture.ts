import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { KB_MEMEX_RECORD_TYPES, KB_MEMEX_SIDECARS, type StoreLayout } from '@williamthorsen/kb/layout';
import { scaffold } from '@williamthorsen/kb/scaffold';
import {
  createAssertion,
  createObservation,
  type KbWriteResult,
  type NewAssertion,
  type NewObservation,
  supersedeAssertion,
} from '@williamthorsen/kb/store';
import { stringify } from 'yaml';

import { makeScratchDir } from './make-scratch-dir.ts';

/** One record of a store fixture, named by a `key` that the result maps to the record's written path. */
export type KbFixtureRecord =
  | { key: string; kind: 'observation'; observation: NewObservation }
  | {
      key: string;
      kind: 'assertion';
      folder: string | null;
      assertion: NewAssertion;
      /** The key of an earlier assertion that this one supersedes. */
      supersedes?: string;
    };

/** A store fixture as written: its root and the absolute path of each record, by key. */
export interface KbStoreFixture {
  root: string;
  layout: StoreLayout;
  paths: Map<string, string>;
}

/**
 * Writes `records`, in order, into a new store of `layout` under a scratch directory that is removed when the current
 * test finishes. Writes every record through `kb`'s own writers, so that each layout stores it in its own form.
 */
export async function createKbStoreFixture(input: {
  layout: StoreLayout;
  records: readonly KbFixtureRecord[];
}): Promise<KbStoreFixture> {
  const root = makeScratchDir(`kb-${input.layout}-`);
  if (input.layout === 'memex') {
    await writeFile(join(root, 'store.yaml'), stringify(buildMemexManifest()));
  }
  await scaffold({ storePath: root, name: 'fixture-kb' });

  const relativePaths = new Map<string, string>();
  for (const record of input.records) {
    relativePaths.set(record.key, await writeRecord({ root, record, relativePaths }));
  }

  const paths = new Map([...relativePaths].map(([key, path]) => [key, join(root, path)]));
  return { root, layout: input.layout, paths };
}

/**
 * Writes a Markdown file without frontmatter into the store's assertions folder, as a record file that the reader
 * cannot map, and returns its absolute path.
 */
export async function writeUnmappableAssertion(input: { fixture: KbStoreFixture; name: string }): Promise<string> {
  const folder = input.fixture.layout === 'memex' ? 'records/assertions' : 'content/assertions';
  const path = join(input.fixture.root, folder, `${input.name}.md`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, '# Not a record\n\nThis file does not have any frontmatter.\n');
  return path;
}

// region | Helpers

/** Builds the `store.yaml` of a memex store that declares `kb`'s record types and sidecars. */
function buildMemexManifest(): Record<string, unknown> {
  return {
    'spec-version': 1,
    id: 'fixture-kb',
    title: 'Fixture knowledge base',
    scope: 'Records that the retrieve helpers read in the memex layout.',
    visibility: 'private',
    sidecars: [...KB_MEMEX_SIDECARS],
    'record-types': KB_MEMEX_RECORD_TYPES,
  };
}

/** Throws with the writer's errors when a write was refused, and returns the written record's path otherwise. */
function requireWritten<T extends { path: string }>(result: KbWriteResult<T>, key: string): string {
  if (!result.ok) {
    throw new Error(`fixture record "${key}" was refused as ${result.reason}: ${result.errors.join('; ')}`);
  }
  return result.record.path;
}

/** Writes one fixture record and returns its store-relative path. */
async function writeRecord(input: {
  root: string;
  record: KbFixtureRecord;
  relativePaths: ReadonlyMap<string, string>;
}): Promise<string> {
  const { root, record } = input;
  if (record.kind === 'observation') {
    return requireWritten(await createObservation({ root, observation: record.observation, home: root }), record.key);
  }
  if (record.supersedes === undefined) {
    const result = await createAssertion({ root, folder: record.folder, assertion: record.assertion });
    return requireWritten(result, record.key);
  }
  const oldPath = input.relativePaths.get(record.supersedes);
  if (oldPath === undefined) {
    throw new Error(`fixture record "${record.key}" supersedes "${record.supersedes}", which is not written before it`);
  }
  const result = await supersedeAssertion({ root, path: oldPath, folder: record.folder, assertion: record.assertion });
  if (!result.ok) {
    throw new Error(`fixture record "${record.key}" was refused as ${result.reason}: ${result.errors.join('; ')}`);
  }
  return result.record.new.path;
}

// endregion | Helpers

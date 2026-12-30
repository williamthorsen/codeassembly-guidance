import { join, relative, sep } from 'node:path';

import {
  createNoteScopeMatcher,
  defaultKbConfig,
  loadKbConfig,
  type NoteScopeMatcher,
} from '@williamthorsen/kb/config';
import { KB_MEMEX_RECORD_TYPES, resolveKbDir } from '@williamthorsen/kb/layout';
import { type KbObservation, type KbStoredAssertion, openKbStore } from '@williamthorsen/kb/store';
import { type AliasMap, canonicalize } from '@williamthorsen/kb/tags';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { extractString, parseNoteSafely } from '../kb-shared/note-helpers.ts';
import { loadAliasesOrEmpty } from '../kb-shared/tag-helpers.ts';
import { listUnsearchedPrivateStores } from './list-unsearched-private-stores.ts';
import { type RecallFn, recallNotes } from './recall.ts';
import { resolveScope } from './scope.ts';
import type { RawHit, RecallFilters, ScopedKb, SearchedStore, SearchHit, SearchResult } from './types.ts';

// The folders of a memex store that contain the assertions and the observations that the reader maps.
const MEMEX_RECORD_FOLDERS = ['assertion', 'observation']
  .map((recordType) => KB_MEMEX_RECORD_TYPES[recordType]?.directory)
  .filter((directory) => directory !== undefined)
  .map((directory) => `records/${directory}/`);

/**
 * Recalls the notes matching `query` across every in-scope knowledge base, types each hit through its store's reader,
 * and applies the mechanical filters.
 *
 * A hit on a record that the reader lists becomes an assertion or an observation hit. A hit on a record file that the
 * reader cannot map is reported in `warnings`. In a legacy store, a hit that the reader does not list is kept as an
 * `unlisted` note when the store's configured note scope admits it; a note that parses but does not have frontmatter
 * is kept as well, and a note whose file cannot be read is reported in `warnings`. Any other hit is dropped. A store
 * that the reader cannot open is reported in `warnings`, and its hits are dropped.
 *
 * Returns an empty hit list and an `emptyScopeDiagnostic` for an empty scope. Names every registered `private` store
 * that the search did not cover in `unsearchedPrivateStores`.
 *
 * `home` overrides the directory from which the user-global `kb.yaml` is read, and `recall` replaces the default
 * ripgrep recall; both exist so that a test can run against fixtures without spawning a process.
 */
export async function searchNotes(input: {
  query: string;
  allKbs: boolean;
  storeName?: string;
  filters: RecallFilters;
  startDir: string;
  home?: string;
  recall?: RecallFn;
}): Promise<SearchResult> {
  const {
    kbs: inScopeKbs,
    registeredStores,
    registryError,
    storeNotFound,
  } = await resolveScope({
    startDir: input.startDir,
    allKbs: input.allKbs,
    ...(input.storeName !== undefined && { storeName: input.storeName }),
    ...(input.home !== undefined && { home: input.home }),
  });
  if (inScopeKbs.length === 0) {
    return {
      hits: [],
      scopedKbs: [],
      warnings: composeWarnings({ registryError, missingKbs: [] }),
      stores: new Map(),
      recalledCount: 0,
      unsearchedPrivateStores: await listUnsearchedPrivateStores({ registeredStores, searchedPaths: [] }),
      emptyScopeDiagnostic: composeEmptyScopeDiagnostic({ storeNotFound, registryError }),
    };
  }

  const recall = input.recall ?? recallNotes;
  const { hits: rawHits, missingKbs } = await recall({ query: input.query, scopedKbs: inScopeKbs });

  const { indexes, warnings: storeWarnings } = await indexStoresForHits({ hits: rawHits, scopedKbs: inScopeKbs });
  const { hits: typedHits, warnings: hitWarnings } = await typeHits({ hits: rawHits, indexes });
  const aliasesByKb = await loadAliasesForHits(typedHits.map((typed) => typed.hit));
  const hits = typedHits.filter((typed) =>
    passesFilters({
      fields: readFilterFields(typed),
      path: typed.hit.path,
      filters: input.filters,
      aliases: aliasesByKb.get(typed.hit.kbPath) ?? new Map<string, string>(),
    }),
  );

  const searchedKbs = inScopeKbs.filter((kb) => missingKbs.every((missing) => missing.path !== kb.path));
  const stores = new Map<string, SearchedStore>(
    [...indexes].map(([kbPath, index]) => [kbPath, { layout: index.layout, assertions: index.assertions }]),
  );

  return {
    hits,
    scopedKbs: searchedKbs,
    warnings: [...composeWarnings({ registryError, missingKbs }), ...storeWarnings, ...hitWarnings],
    stores,
    recalledCount: typedHits.length,
    unsearchedPrivateStores: await listUnsearchedPrivateStores({
      registeredStores,
      searchedPaths: searchedKbs.map((kb) => kb.path),
    }),
  };
}

// region | Helpers

/** Reports whether any of the note's tags equals one of `wanted` once both sides are canonicalized through `aliases`. */
function hasAnyTag(input: { noteTags: readonly string[]; wanted: readonly string[]; aliases: AliasMap }): boolean {
  const { noteTags, wanted, aliases } = input;
  const wantedCanonical = new Set(wanted.map((tag) => canonicalize(tag, aliases).toLowerCase()));
  return noteTags.some((tag) => wantedCanonical.has(canonicalize(tag, aliases).toLowerCase()));
}

/**
 * Types each recalled hit through its store's index, collecting a warning for each hit on a record file that the
 * reader cannot map and on a legacy note that cannot be read. Drops a hit whose store did not open, and a hit outside
 * both the reader's records and a legacy store's note scope.
 */
async function typeHits(input: {
  hits: readonly RawHit[];
  indexes: ReadonlyMap<string, StoreIndex>;
}): Promise<{ hits: SearchHit[]; warnings: string[] }> {
  const hits: SearchHit[] = [];
  const warnings: string[] = [];
  for (const hit of input.hits) {
    const index = input.indexes.get(hit.kbPath);
    if (index === undefined) {
      continue;
    }
    const indexed = index.records.get(hit.path);
    if (indexed !== undefined) {
      hits.push({ hit, ...indexed });
      continue;
    }
    const errors = index.problems.get(hit.path);
    if (errors !== undefined) {
      warnings.push(`record at "${hit.path}" could not be read: ${errors.join('; ')}`);
      continue;
    }
    const relativePath = toRelativePath(hit.kbPath, hit.path);
    if (index.layout === 'memex') {
      // memex reports neither a record nor a problem for a file in a record folder that it cannot parse.
      if (MEMEX_RECORD_FOLDERS.some((folder) => relativePath.startsWith(folder))) {
        warnings.push(`record at "${hit.path}" could not be read: the store does not read it as a record`);
      }
      continue;
    }
    if (!index.matcher.isNote(relativePath)) {
      continue;
    }
    const parsed = await parseNoteSafely(hit.path);
    if (parsed.note === null) {
      warnings.push(`note at "${hit.path}" could not be read: ${parsed.error}`);
      continue;
    }
    hits.push({ hit, kind: 'unlisted', note: parsed.note });
  }
  return { hits, warnings };
}

/** Renders a hit's absolute path as the slash-separated, KB-root-relative path that the note-scope matcher expects. */
function toRelativePath(kbPath: string, notePath: string): string {
  return relative(kbPath, notePath).split(sep).join('/');
}

/**
 * Opens the reader of every KB that produced a hit and indexes its records and problems by absolute path, keyed by KB
 * root path. Adds a warning for a store that the reader cannot open, which is left out of the result, so that one bad
 * store never fails a multi-store search.
 */
async function indexStoresForHits(input: {
  hits: readonly RawHit[];
  scopedKbs: ScopedKb[];
}): Promise<{ indexes: Map<string, StoreIndex>; warnings: string[] }> {
  const indexes = new Map<string, StoreIndex>();
  const warnings: string[] = [];
  const kbPaths = new Set(input.hits.map((rawHit) => rawHit.kbPath));
  for (const kbPath of kbPaths) {
    try {
      indexes.set(kbPath, await indexStore({ kbPath, scopedKbs: input.scopedKbs, warnings }));
    } catch (error) {
      warnings.push(formatStoreUnreadable({ kbPath, scopedKbs: input.scopedKbs, error }));
    }
  }
  return { indexes, warnings };
}

/**
 * Reads one store's records and problems through its reader. For a legacy store, also builds the note-scope matcher
 * that admits the notes that the reader does not list, falling back to {@link defaultKbConfig} and adding a
 * config-health warning to `warnings` when the store's `.kb/config.yaml` is malformed.
 */
async function indexStore(input: { kbPath: string; scopedKbs: ScopedKb[]; warnings: string[] }): Promise<StoreIndex> {
  const { kbPath } = input;
  const reader = await openKbStore({ root: kbPath });
  const [assertions, observations] = await Promise.all([reader.listAssertions(), reader.listObservations()]);

  const records = new Map<string, IndexedRecord>();
  for (const record of assertions.records) {
    records.set(join(kbPath, record.path), { kind: 'assertion', record });
  }
  for (const record of observations.records) {
    records.set(join(kbPath, record.path), { kind: 'observation', record });
  }
  const problems = new Map<string, string[]>();
  for (const problem of [...assertions.problems, ...observations.problems]) {
    problems.set(join(kbPath, problem.path), problem.errors);
  }

  if (reader.layout === 'memex') {
    return { layout: 'memex', assertions: assertions.records, records, problems };
  }
  let config = defaultKbConfig;
  try {
    config = await loadKbConfig({ kbRoot: { path: kbPath, kbDir: resolveKbDir(kbPath) } });
  } catch (error) {
    input.warnings.push(formatConfigInvalid({ kbPath, scopedKbs: input.scopedKbs, error }));
  }
  return {
    layout: 'legacy',
    assertions: assertions.records,
    records,
    problems,
    matcher: createNoteScopeMatcher(config),
  };
}

/** Phrases the config-health warning for a KB whose `.kb/config.yaml` could not be loaded. */
function formatConfigInvalid(input: { kbPath: string; scopedKbs: ScopedKb[]; error: unknown }): string {
  const name = input.scopedKbs.find((kb) => kb.path === input.kbPath)?.name ?? null;
  const message = describeError(input.error);
  return name === null
    ? `discovered KB config invalid at ${input.kbPath}: ${message}`
    : `registry KB "${name}" config invalid: ${message}`;
}

/** Phrases the warning for a KB whose reader could not open it. */
function formatStoreUnreadable(input: { kbPath: string; scopedKbs: ScopedKb[]; error: unknown }): string {
  const name = input.scopedKbs.find((kb) => kb.path === input.kbPath)?.name ?? null;
  const message = describeError(input.error);
  return name === null
    ? `discovered KB at ${input.kbPath} could not be read: ${message}`
    : `registry KB "${name}" could not be read: ${message}`;
}

/** Loads the tag-alias map of every KB that produced a hit, keyed by KB root path. */
async function loadAliasesForHits(hits: readonly RawHit[]): Promise<Map<string, AliasMap>> {
  const aliasesByKb = new Map<string, AliasMap>();
  const kbPaths = new Set(hits.map((hit) => hit.kbPath));
  for (const kbPath of kbPaths) {
    aliasesByKb.set(kbPath, await loadAliasesOrEmpty(kbPath));
  }
  return aliasesByKb;
}

/**
 * Applies the mechanical filters to one hit, matching tags through the hit's KB `aliases`. A hit that does not have a
 * Diátaxis facet or tags, such as an observation or a note without parseable frontmatter, fails `--diataxis` and
 * `--tag` and passes `excludeTags`; the path-based `--folder` filter applies to every hit.
 */
function passesFilters(input: {
  fields: FilterFields;
  path: string;
  filters: RecallFilters;
  aliases: AliasMap;
}): boolean {
  const { fields, path, filters, aliases } = input;

  if (filters.folder !== undefined && !path.toLowerCase().includes(`/${filters.folder.toLowerCase()}/`)) {
    return false;
  }
  if (filters.diataxis !== undefined && fields.diataxis?.toLowerCase() !== filters.diataxis.toLowerCase()) {
    return false;
  }
  if (filters.tag !== undefined && !hasAnyTag({ noteTags: fields.tags, wanted: [filters.tag], aliases })) {
    return false;
  }
  if (filters.excludeTags !== undefined && hasAnyTag({ noteTags: fields.tags, wanted: filters.excludeTags, aliases })) {
    return false;
  }
  return true;
}

/** Reads the fields that the mechanical filters test from a record or an unlisted note. */
function readFilterFields(typed: SearchHit): FilterFields {
  if (typed.kind === 'unlisted') {
    const frontmatter = typed.note.frontmatter;
    return { diataxis: extractString(frontmatter?.extra, 'diataxis'), tags: frontmatter?.tags ?? [] };
  }
  return { diataxis: extractString(typed.record.extra, 'diataxis'), tags: typed.record.tags };
}

/**
 * Phrases the operator-facing registry-health warnings in deterministic order: the malformed-registry warning first,
 * then one dead-path warning per missing KB. A missing KB without a registry name can occur only in a race
 * between discovery and the existence check.
 */
function composeWarnings(input: { registryError: string | undefined; missingKbs: ScopedKb[] }): string[] {
  const warnings: string[] = [];
  if (input.registryError !== undefined) {
    warnings.push(formatRegistryInvalid(input.registryError));
  }
  for (const kb of input.missingKbs) {
    warnings.push(
      kb.name === null
        ? `discovered KB path does not exist: ${kb.path}`
        : `registry KB "${kb.name}" path does not exist: ${kb.path}`,
    );
  }
  return warnings;
}

/** Phrases the malformed-registry message, so that the two channels that report it cannot drift. */
function formatRegistryInvalid(registryError: string): string {
  return `registry invalid: ${registryError}`;
}

/** Phrases the run-level diagnostic for an empty scope. */
function composeEmptyScopeDiagnostic(input: {
  storeNotFound: string | undefined;
  registryError: string | undefined;
}): string {
  if (input.storeNotFound !== undefined) {
    return `store "${input.storeNotFound}" is not registered in kb.yaml`;
  }
  if (input.registryError !== undefined) {
    return formatRegistryInvalid(input.registryError);
  }
  return 'no knowledge base configured or discovered';
}

// endregion | Helpers

// region | Types

/** The fields of a hit that the mechanical filters test. */
interface FilterFields {
  diataxis: string | null;
  tags: readonly string[];
}

/** A record that a store's reader lists, typed by the reader. */
type IndexedRecord = { kind: 'assertion'; record: KbStoredAssertion } | { kind: 'observation'; record: KbObservation };

/**
 * One store's records and problems, keyed by absolute path. A legacy store also has the matcher of its configured note
 * scope, which admits the notes that its reader does not list.
 */
type StoreIndex = SearchedStore & {
  records: Map<string, IndexedRecord>;
  problems: Map<string, string[]>;
} & ({ layout: 'memex' } | { layout: 'legacy'; matcher: NoteScopeMatcher });

// endregion | Types

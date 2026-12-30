import { join } from 'node:path';

import type { StoreVisibility } from '@williamthorsen/kb/config';
import { resolveKbDir, TAXONOMY_FILE } from '@williamthorsen/kb/layout';
import { loadTaxonomy, resolveDomain } from '@williamthorsen/kb/taxonomy';

import { readStoreAssertions } from '../kb-shared/read-store-assertions.ts';
import { type DeclarationReport, loadStoreDeclaration, reportDeclaration } from './list-knowledge-bases.ts';

/** A store's declaration, and its declared taxonomy compared with the folders that its notes actually occupy. */
export interface KbSurvey extends DeclarationReport {
  /** Absolute path of `.kb/taxonomy.yaml`, whether or not the file exists. */
  taxonomyPath: string;
  /** The store's effective visibility; a write into a `shared` store requires `--shared`. */
  visibility: StoreVisibility;
  /** Every declared domain, ordered by path. */
  domains: SurveyedDomain[];
  /** Every folder containing notes outside every declared domain, ordered by path. */
  undeclaredFolders: SurveyedFolder[];
}

/** A domain declared by the taxonomy, with the count of the store's notes beneath it. */
export interface SurveyedDomain {
  /** The domain's assertions-root-relative slash-path. */
  path: string;
  /** The one-line description, empty when the domain was declared without one. */
  description: string;
  /** Whether the domain was declared under `provisional:`, and so has not been reviewed. */
  provisional: boolean;
  /** Notes at the domain or in any folder beneath it. */
  noteCount: number;
}

/** A folder containing notes outside every declared domain. */
export interface SurveyedFolder {
  /** The folder's assertions-root-relative slash-path. */
  path: string;
  /** Notes at the folder or in any folder beneath it. */
  noteCount: number;
}

/**
 * Reads a store's shape: its declaration, its taxonomy, and the folders that its assertions occupy.
 *
 * The assertions come from `kb`'s reader, whichever layout the store is in, and an assertion file that the reader
 * cannot map still counts toward its folder. A folder is undeclared on the same terms that `taxonomy.undeclared` uses:
 * the folder that directly contains an assertion, matched against the taxonomy exactly. A folder nested under a
 * declared domain is therefore still reported. The survey still runs for a store declaring nothing: Every folder
 * containing assertions is then undeclared.
 *
 * A malformed `store.yaml`, `.kb/config.yaml`, or `.kb/taxonomy.yaml` throws a `KbLoaderError` from the loader that
 * read it.
 */
export async function surveyKb(input: { kbPath: string }): Promise<KbSurvey> {
  const kbRoot = { path: input.kbPath, kbDir: resolveKbDir(input.kbPath) };
  const [declaration, taxonomy, store] = await Promise.all([
    loadStoreDeclaration(input.kbPath),
    loadTaxonomy({ kbRoot }),
    readStoreAssertions({ storePath: input.kbPath }),
  ]);
  const relativePaths = [...store.assertions, ...store.problems].map((entry) => entry.relativePath);

  // A note at the assertions root does not resolve to a domain and so does not count toward any folder.
  const notesByFolder = new Map<string, number>();
  for (const relativePath of relativePaths) {
    const folder = resolveDomain(relativePath, store.assertionsDir);
    if (folder !== undefined) {
      notesByFolder.set(folder, (notesByFolder.get(folder) ?? 0) + 1);
    }
  }

  const domains = taxonomy
    .entries()
    .map(([path, entry]) => ({
      path,
      description: entry.description,
      provisional: entry.provisional,
      noteCount: countNotesUnder(path, notesByFolder),
    }))
    .toArray()
    .toSorted(compareByPath);

  const undeclaredFolders = notesByFolder
    .keys()
    .filter((path) => !taxonomy.has(path))
    .map((path) => ({ path, noteCount: countNotesUnder(path, notesByFolder) }))
    .toArray()
    .toSorted(compareByPath);

  return {
    ...reportDeclaration(declaration.keys),
    taxonomyPath: join(input.kbPath, TAXONOMY_FILE),
    visibility: declaration.visibility,
    domains,
    undeclaredFolders,
  };
}

// region | Helpers

/** Orders survey entries by their slash-path. */
function compareByPath(a: { path: string }, b: { path: string }): number {
  if (a.path === b.path) {
    return 0;
  }
  return a.path < b.path ? -1 : 1;
}

/** Counts the notes at `path` or in any folder beneath it. */
function countNotesUnder(path: string, notesByFolder: ReadonlyMap<string, number>): number {
  const prefix = `${path}/`;
  let count = 0;
  for (const [folder, notes] of notesByFolder) {
    if (folder === path || folder.startsWith(prefix)) {
      count += notes;
    }
  }
  return count;
}

// endregion | Helpers

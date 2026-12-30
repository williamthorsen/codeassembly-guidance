// Shapes for the shared, type-blind note search primitive.

import type { ParsedNote } from '@williamthorsen/kb/frontmatter';
import type { StoreLayout } from '@williamthorsen/kb/layout';
import type { KbObservation, KbStoredAssertion } from '@williamthorsen/kb/store';

/** A single ripgrep hit before frontmatter parsing and normalization. */
export interface RawHit {
  /** Absolute path to the matched note file. */
  path: string;
  /** Name of the KB to which the note belongs, or `null` for a registry-less discovered KB. */
  kbName: string | null;
  /** Absolute path to the KB root to which the note belongs. */
  kbPath: string;
  /** A context snippet drawn from the matching line and its neighbors. */
  snippet: string;
}

/** The mechanical filters applied to recalled hits, each parsed from the flag of the same name. */
export interface RecallFilters {
  /** Restricts to notes whose Diátaxis facet (the `diataxis` extra field) matches, case-insensitively. */
  diataxis?: string;
  /** Drops notes that have any of these tags (canonical or alias), case-insensitively. */
  excludeTags?: string[];
  /** Restricts to notes whose path contains this folder segment, case-insensitively. */
  folder?: string;
  /** Restricts to notes that have this tag (canonical or alias), case-insensitively. */
  tag?: string;
}

/** A store declared in the merged `kb.yaml` registry. */
export interface RegisteredStore {
  /** The store's registry name. */
  name: string;
  /** Absolute path to the store's root directory. */
  path: string;
}

/** A knowledge base resolved as in-scope for the current query. */
export interface ScopedKb {
  /** The KB's display name. `null` for a `.kb/`-discovered KB without a registry entry. */
  name: string | null;
  /** Absolute path to the KB's root directory. */
  path: string;
  /** How the KB was added to scope. */
  via: 'discovery' | 'registry-default' | 'registry-in-default-scope' | 'registry-all' | 'registry-named';
}

/**
 * A recalled note that passed the mechanical filters: a record that the store's reader lists, typed by the reader, or
 * a note in a legacy store's note scope that the reader does not list.
 */
export type SearchHit =
  | { hit: RawHit; kind: 'assertion'; record: KbStoredAssertion }
  | { hit: RawHit; kind: 'observation'; record: KbObservation }
  | {
      hit: RawHit;
      kind: 'unlisted';
      /** The parsed note; its `frontmatter` is `null` when the block is missing or malformed. */
      note: ParsedNote;
    };

/** A store that produced a hit, as its reader read it. */
export interface SearchedStore {
  layout: StoreLayout;
  /** Every assertion of the store, recalled or not, in which a command resolves supersession. */
  assertions: KbStoredAssertion[];
}

export interface SearchResult {
  hits: SearchHit[];
  /** The knowledge bases actually searched: in-scope KBs minus any whose path did not exist on disk. */
  scopedKbs: ScopedKb[];
  /** Operator-facing health problems, in deterministic order; always present, possibly empty. */
  warnings: string[];
  /** The stores that produced a hit, keyed by store root path. */
  stores: Map<string, SearchedStore>;
  /** Hits before the mechanical filters ran, so that a command can tell "nothing matched" from "all filtered out". */
  recalledCount: number;
  /** The registered `private` stores that the search did not cover, including in-scope stores whose path is missing. */
  unsearchedPrivateStores: RegisteredStore[];
  /** Set only when the resolved scope is empty; the command reports it as the run diagnostic. */
  emptyScopeDiagnostic?: string;
}

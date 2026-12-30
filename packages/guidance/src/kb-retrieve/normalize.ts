import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import type { ParsedNote } from '@williamthorsen/kb/frontmatter';
import type { KbStoredAssertion } from '@williamthorsen/kb/store';

import type { RawHit, SearchedStore, SearchHit } from '../kb-search/types.ts';
import { computeAgeDays, extractString, parseNoteSafely, readStringList } from '../kb-shared/note-helpers.ts';
import type { AssertionCandidate, Supersession } from './types.ts';

const MAX_SUPERSESSION_HOPS = 32;

// A legacy `superseded-by` that begins with this segment is relative to the store root, as `kb`'s writers write it.
const LEGACY_CONTENT_PREFIX = 'content/';

/** A search hit that the assertion projection accepts: an assertion record, or an unlisted legacy note. */
export type AssertionSearchHit = Extract<SearchHit, { kind: 'assertion' | 'unlisted' }>;

/**
 * Projects the shared search primitive's assertion and unlisted hits onto the assertion candidate table, resolving a
 * record's supersession among the assertions of its store in `stores`.
 */
export async function normalizeHits(input: {
  hits: readonly AssertionSearchHit[];
  stores: ReadonlyMap<string, SearchedStore>;
  now: Date;
}): Promise<AssertionCandidate[]> {
  const successorIndexes = new Map<string, SuccessorIndex>();
  const candidates: AssertionCandidate[] = [];
  for (const searchHit of input.hits) {
    if (searchHit.kind === 'unlisted') {
      candidates.push(await toNoteCandidate({ hit: searchHit.hit, note: searchHit.note, now: input.now }));
      continue;
    }
    const { hit, record } = searchHit;
    let successors = successorIndexes.get(hit.kbPath);
    if (successors === undefined) {
      successors = buildSuccessorIndex({ kbPath: hit.kbPath, store: input.stores.get(hit.kbPath) });
      successorIndexes.set(hit.kbPath, successors);
    }
    candidates.push(toRecordCandidate({ hit, record, successors, now: input.now }));
  }
  return candidates;
}

// region | Helpers

/**
 * Indexes the assertions of one store by the record that each one supersedes, so that a walk can step from a record to
 * its successor. A memex assertion names the record that it supersedes in `supersedes`, as a filename stem; a legacy
 * assertion names its successor in `superseded-by`, so the legacy index steps through each successor's absolute path.
 */
function buildSuccessorIndex(input: { kbPath: string; store: SearchedStore | undefined }): SuccessorIndex {
  const { kbPath, store } = input;
  const assertions = store?.assertions ?? [];
  if (store?.layout === 'memex') {
    const bySupersededStem = new Map<string, KbStoredAssertion>();
    for (const assertion of assertions) {
      if (assertion.supersedes !== undefined && !bySupersededStem.has(assertion.supersedes)) {
        bySupersededStem.set(assertion.supersedes, assertion);
      }
    }
    return {
      next: (path) => {
        const successor = bySupersededStem.get(basename(path, '.md'));
        return successor === undefined ? { kind: 'none' } : { kind: 'found', path: join(kbPath, successor.path) };
      },
    };
  }

  const byPath = new Map(assertions.map((assertion) => [join(kbPath, assertion.path), assertion]));
  return {
    next: (path) => {
      const ref = extractString(byPath.get(path)?.extra, 'superseded-by');
      if (ref === null) {
        return { kind: 'none' };
      }
      const target = resolveLegacyReference({ kbPath, fromPath: path, ref });
      return byPath.has(target) ? { kind: 'found', path: target } : { kind: 'missing', path: target };
    },
  };
}

/**
 * Resolves a legacy `superseded-by` reference to an absolute path: a store-relative reference against the store root,
 * and any other relative reference against the directory of the note that declares it.
 */
function resolveLegacyReference(input: { kbPath: string; fromPath: string; ref: string }): string {
  const { kbPath, fromPath, ref } = input;
  if (isAbsolute(ref)) {
    return ref;
  }
  return resolve(ref.startsWith(LEGACY_CONTENT_PREFIX) ? kbPath : dirname(fromPath), ref);
}

/**
 * Follows a record's successors to its canonical successor. On a defective chain it stops early, reporting the
 * furthest successor that it reached and a `diagnostic` naming the defect.
 */
function resolveRecordSupersession(input: { path: string; successors: SuccessorIndex }): Supersession {
  let step = input.successors.next(input.path);
  if (step.kind === 'none') {
    return { superseded: false, canonicalPath: null };
  }

  const visited = new Set<string>([input.path]);
  let canonicalPath: string | null = null;
  for (let hop = 0; hop < MAX_SUPERSESSION_HOPS; hop += 1) {
    if (step.kind === 'none') {
      return { superseded: true, canonicalPath };
    }
    if (visited.has(step.path)) {
      return { superseded: true, canonicalPath, diagnostic: `superseded-by cycle at ${step.path}` };
    }
    if (step.kind === 'missing') {
      return { superseded: true, canonicalPath, diagnostic: `superseded-by target not readable: ${step.path}` };
    }
    visited.add(step.path);
    canonicalPath = step.path;
    step = input.successors.next(step.path);
  }
  return step.kind === 'none'
    ? { superseded: true, canonicalPath }
    : { superseded: true, canonicalPath, diagnostic: 'superseded-by chain exceeded the hop limit' };
}

/**
 * Follows an unlisted note's `superseded-by` chain through the files that it names, to its canonical successor. On a
 * defective chain it stops early, reporting the furthest successor that it reached and a `diagnostic` naming the
 * defect.
 */
async function resolveNoteSupersession(input: { hit: RawHit; note: ParsedNote }): Promise<Supersession> {
  const firstHop = extractString(input.note.frontmatter?.extra, 'superseded-by');
  if (firstHop === null) {
    return { superseded: false, canonicalPath: null };
  }

  const visited = new Set<string>([input.hit.path]);
  let currentPath = input.hit.path;
  let nextRef: string | null = firstHop;
  let canonicalPath: string | null = null;

  for (let hop = 0; hop < MAX_SUPERSESSION_HOPS; hop += 1) {
    if (nextRef === null) {
      break;
    }
    const resolvedPath = resolveLegacyReference({ kbPath: input.hit.kbPath, fromPath: currentPath, ref: nextRef });
    if (visited.has(resolvedPath)) {
      return { superseded: true, canonicalPath, diagnostic: `superseded-by cycle at ${resolvedPath}` };
    }
    visited.add(resolvedPath);

    const successor = await parseNoteSafely(resolvedPath);
    if (successor.note === null) {
      return {
        superseded: true,
        canonicalPath,
        diagnostic: `superseded-by target not readable: ${resolvedPath}`,
      };
    }
    canonicalPath = resolvedPath;
    currentPath = resolvedPath;
    nextRef = extractString(successor.note.frontmatter?.extra, 'superseded-by');
  }

  if (nextRef !== null) {
    return { superseded: true, canonicalPath, diagnostic: 'superseded-by chain exceeded the hop limit' };
  }
  return { superseded: true, canonicalPath };
}

/**
 * Projects an unlisted note and its hit metadata onto an assertion candidate. A note whose frontmatter is missing or
 * malformed yields a low-signal candidate with a `diagnostic`.
 */
async function toNoteCandidate(input: { hit: RawHit; note: ParsedNote; now: Date }): Promise<AssertionCandidate> {
  const { hit, note, now } = input;
  const frontmatter = note.frontmatter;
  const extra = frontmatter?.extra;

  const title = frontmatter !== null && frontmatter.title !== '' ? frontmatter.title : basename(hit.path);
  const addressedBy = readStringList(extra, 'addressed-by');

  const candidate: AssertionCandidate = {
    path: hit.path,
    title,
    diataxis: extractString(extra, 'diataxis'),
    tags: frontmatter?.tags ?? [],
    snippet: hit.snippet,
    lastVerifiedAgeDays: computeAgeDays(extractString(extra, 'last-verified'), now),
    supersession: await resolveNoteSupersession({ hit, note }),
    kbName: hit.kbName,
    ...(addressedBy.length > 0 && { addressedBy }),
  };
  if (frontmatter === null) {
    candidate.diagnostic = 'frontmatter missing or malformed; degraded to a low-signal candidate';
  }
  return candidate;
}

/** Projects an assertion record and its hit metadata onto an assertion candidate. */
function toRecordCandidate(input: {
  hit: RawHit;
  record: KbStoredAssertion;
  successors: SuccessorIndex;
  now: Date;
}): AssertionCandidate {
  const { hit, record, successors, now } = input;
  return {
    path: hit.path,
    title: record.title,
    diataxis: extractString(record.extra, 'diataxis'),
    tags: record.tags,
    snippet: hit.snippet,
    lastVerifiedAgeDays: computeAgeDays(record.verifiedAt ?? null, now),
    supersession: resolveRecordSupersession({ path: hit.path, successors }),
    kbName: hit.kbName,
    ...(record.addressedBy.length > 0 && { addressedBy: record.addressedBy }),
  };
}

// endregion | Helpers

// region | Types

/** One step of a supersession walk: no successor, a successor in the store, or a reference to a missing one. */
type SuccessorStep = { kind: 'none' } | { kind: 'found' | 'missing'; path: string };

/** Steps from the absolute path of an assertion of one store to its successor. */
interface SuccessorIndex {
  next: (path: string) => SuccessorStep;
}

// endregion | Types

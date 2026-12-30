import { dirname, isAbsolute, resolve } from 'node:path';

import type { Finding } from '@williamthorsen/kb';

import { extractMemexReferenceId } from '../kb-shared/extract-memex-reference-id.ts';
import type { StoreAssertion, StoreAssertions } from '../kb-shared/read-store-assertions.ts';

/** One end of a supersede edge: the absolute path that the reference resolves to, and the reference as written. */
interface SupersedeRef {
  target: string;
  raw: string;
}

interface SupersedeNode {
  /** The note that supersedes this one; `null` when absent. */
  supersededBy: SupersedeRef | null;
  /** The note that this one supersedes; `null` when absent. */
  supersedes: SupersedeRef | null;
}

/**
 * Validates the store-wide supersede graph, emitting one finding per dangling target, per cycle member, and per
 * asymmetric edge.
 *
 * A legacy store records both ends of an edge, as `supersedes` and `superseded-by` paths. A memex store records only
 * `supersedes`, as a `<slug>--<ULID>` reference, so the graph derives each `superseded-by` from it, and a reference
 * that does not resolve is left to `kb check`, which reports it as `memex.unresolved-reference`.
 */
export function detectSupersede(input: { storePath: string; store: StoreAssertions }): Finding[] {
  const { assertions, problems } = input.store;
  const present = new Set([
    ...assertions.map((assertion) => assertion.path),
    ...problems.map((problem) => problem.path),
  ]);
  const graph =
    input.store.layout === 'memex'
      ? buildMemexGraph(assertions)
      : buildLegacyGraph({ storePath: input.storePath, assertions, present });

  const findings: Finding[] = [];
  for (const assertion of assertions) {
    findings.push(
      ...danglingFindings({ path: assertion.path, node: graph.get(assertion.path), present }),
      ...asymmetricFindings({ path: assertion.path, graph }),
    );
  }
  findings.push(...cycleFindings({ paths: assertions.map((assertion) => assertion.path), graph }));
  return findings;
}

// region | Helpers

/** Reports an asymmetric edge: `A.superseded-by → B` without the matching `B.supersedes → A`. */
function asymmetricFindings(input: { path: string; graph: ReadonlyMap<string, SupersedeNode> }): Finding[] {
  const { path, graph } = input;
  const node = graph.get(path);
  if (node === undefined || node.supersededBy === null) return [];
  const successorPath = node.supersededBy.target;
  const successor = graph.get(successorPath);
  // A dangling target is reported separately.
  if (successor === undefined) return [];
  if (successor.supersedes?.target === path) return [];
  return [
    {
      path,
      rule: 'supersede.asymmetric',
      severity: 'warning',
      message: `superseded-by points to ${successorPath}, but that note's supersedes does not point back here`,
    },
  ];
}

/** Builds a legacy store's graph from each assertion's `supersedes` and `superseded-by` paths. */
function buildLegacyGraph(input: {
  storePath: string;
  assertions: readonly StoreAssertion[];
  present: ReadonlySet<string>;
}): Map<string, SupersedeNode> {
  const graph = new Map<string, SupersedeNode>();
  for (const assertion of input.assertions) {
    const supersededBy = assertion.extra['superseded-by'];
    graph.set(assertion.path, {
      supersedes: resolveLegacyRef({ ...input, notePath: assertion.path, raw: assertion.supersedes }),
      supersededBy: resolveLegacyRef({
        ...input,
        notePath: assertion.path,
        raw: typeof supersededBy === 'string' ? supersededBy : undefined,
      }),
    });
  }
  return graph;
}

/**
 * Builds a memex store's graph from each assertion's `supersedes` reference, resolved by its ULID to the assertion
 * whose id it is, and derives the `superseded-by` edge that the layout does not record.
 */
function buildMemexGraph(assertions: readonly StoreAssertion[]): Map<string, SupersedeNode> {
  const pathById = new Map<string, string>();
  for (const assertion of assertions) {
    if (assertion.id !== undefined) pathById.set(assertion.id, assertion.path);
  }

  const graph = new Map<string, SupersedeNode>(
    assertions.map((assertion) => [assertion.path, { supersedes: null, supersededBy: null }]),
  );
  for (const assertion of assertions) {
    const raw = assertion.supersedes?.trim();
    if (raw === undefined || raw === '') continue;
    const target = pathById.get(extractMemexReferenceId(raw));
    const node = graph.get(assertion.path);
    const predecessor = target === undefined ? undefined : graph.get(target);
    if (target === undefined || node === undefined || predecessor === undefined) continue;
    node.supersedes = { target, raw };
    predecessor.supersededBy = { target: assertion.path, raw: assertion.path };
  }
  return graph;
}

/**
 * Detects cycles reachable by following `superseded-by` edges, in a depth-first walk. Each note on a cycle gets one
 * `supersede.cycle` finding. An edge to a note outside the store terminates the walk, because a dangling edge cannot
 * close a cycle.
 */
function cycleFindings(input: { paths: readonly string[]; graph: ReadonlyMap<string, SupersedeNode> }): Finding[] {
  const { paths, graph } = input;
  const onCycle = new Set<string>();
  // The supersede graph is functional: each note has at most one outgoing `superseded-by` edge, so every walk follows
  // a unique successor chain, and a node is marked `visited` only by the walk that follows its chain. The `onStack`
  // check below catches a cycle in that chain within the same walk, and one shared `visited` set never hides a cycle.
  const visited = new Set<string>();

  for (const start of paths) {
    if (visited.has(start)) continue;
    const stack: string[] = [];
    const onStack = new Set<string>();
    let current: string | null = start;
    while (current !== null && graph.has(current)) {
      if (onStack.has(current)) {
        // Mark the cycle from the first occurrence of `current` to the top of the stack.
        for (let index = stack.indexOf(current); index < stack.length; index += 1) {
          const member = stack[index];
          if (member !== undefined) onCycle.add(member);
        }
        break;
      }
      if (visited.has(current)) break;
      visited.add(current);
      stack.push(current);
      onStack.add(current);
      current = graph.get(current)?.supersededBy?.target ?? null;
    }
  }

  return paths
    .filter((path) => onCycle.has(path))
    .map((path) => ({
      path,
      rule: 'supersede.cycle',
      severity: 'error',
      message: 'note participates in a superseded-by cycle',
    }));
}

/** Reports a dangling `superseded-by` or `supersedes` target that does not resolve to a note in the store. */
function danglingFindings(input: {
  path: string;
  node: SupersedeNode | undefined;
  present: ReadonlySet<string>;
}): Finding[] {
  const { path, node, present } = input;
  if (node === undefined) return [];
  const findings: Finding[] = [];
  for (const [field, ref] of [
    ['superseded-by', node.supersededBy],
    ['supersedes', node.supersedes],
  ] as const) {
    if (ref !== null && !present.has(ref.target)) {
      findings.push({
        path,
        rule: 'supersede.dangling',
        severity: 'error',
        message: `${field} target does not resolve to a vault note: ${ref.raw}`,
      });
    }
  }
  return findings;
}

/**
 * Resolves a legacy reference to an absolute path: against the store root, as `kb`'s writers record it, when a note
 * is there, and otherwise against the note's directory. Returns `null` when the reference is absent.
 */
function resolveLegacyRef(input: {
  storePath: string;
  notePath: string;
  raw: string | undefined;
  present: ReadonlySet<string>;
}): SupersedeRef | null {
  const raw = input.raw?.trim();
  if (raw === undefined || raw === '') {
    return null;
  }
  if (isAbsolute(raw)) {
    return { target: raw, raw };
  }
  const fromRoot = resolve(input.storePath, raw);
  return { target: input.present.has(fromRoot) ? fromRoot : resolve(dirname(input.notePath), raw), raw };
}

// endregion | Helpers

/**
 * The grouping of lens findings into merged items: the pairs that overlap, and the joins and separations that `--join`
 * and `--keep-apart` decide.
 */
import { CommandError } from './command-error.ts';
import type { LensFinding } from './input-schemas.ts';
import type { MergeDecisions, Source } from './merge.ts';

/**
 * Refuses an unknown reference, a group of fewer than two, overlapping join groups, and a pair both joined and kept
 * apart.
 */
export function checkDecisions(decisions: MergeDecisions, byReference: ReadonlyMap<string, Source>): void {
  const groups = [...decisions.join, ...decisions.keepApart];
  for (const reference of groups.flat()) {
    if (!byReference.has(reference))
      throw new CommandError('invalid-args', `no finding has the reference ${reference}`);
  }
  if (groups.some((group) => group.length < 2 || new Set(group).size < group.length)) {
    throw new CommandError('invalid-args', '--join and --keep-apart each name two or more different findings');
  }
  const joined = decisions.join.flat();
  if (new Set(joined).size < joined.length) {
    throw new CommandError('invalid-args', 'a finding may be in only one --join group');
  }
  const joinedPairs = new Set(decisions.join.flatMap((group) => listPairs(group).map(([a, b]) => pairKey(a, b))));
  const keptApartPairs = decisions.keepApart.flatMap((group) => listPairs(group));
  for (const [a, b] of keptApartPairs) {
    if (joinedPairs.has(pairKey(a, b))) {
      throw new CommandError('invalid-args', `${a} and ${b} are both joined and kept apart`);
    }
  }
}

/** Groups the sources of the pairs into connected groups, each in reference order, ordered by their first source. */
export function groupConnected(pairs: ReadonlyArray<readonly [Source, Source]>): Source[][] {
  const neighbors = new Map<Source, Source[]>();
  for (const [a, b] of pairs) {
    neighbors.set(a, [...(neighbors.get(a) ?? []), b]);
    neighbors.set(b, [...(neighbors.get(b) ?? []), a]);
  }
  const seen = new Set<Source>();
  const groups: Source[][] = [];
  const starts = neighbors
    .keys()
    .toArray()
    .toSorted((a, b) => a.order - b.order);
  for (const start of starts) {
    if (seen.has(start)) continue;
    const group: Source[] = [];
    const pending = [start];
    seen.add(start);
    for (let source = pending.pop(); source !== undefined; source = pending.pop()) {
      group.push(source);
      const nextSources = neighbors.get(source) ?? [];
      for (const next of nextSources) {
        if (seen.has(next)) continue;
        seen.add(next);
        pending.push(next);
      }
    }
    groups.push(group.toSorted((a, b) => a.order - b.order));
  }
  return groups;
}

/** Returns whether two findings' join groups are one group. */
export function isJoined(a: number | undefined, b: number | undefined): boolean {
  return a !== undefined && a === b;
}

/** Returns every unordered pair of the values, in order. */
export function listPairs<Value>(values: readonly Value[]): Array<[Value, Value]> {
  return values.flatMap((a, index) => values.slice(index + 1).map((b): [Value, Value] => [a, b]));
}

/** Returns whether two findings name the same file and line ranges that intersect. */
export function overlaps(a: LensFinding, b: LensFinding): boolean {
  if (a.file !== b.file) return false;
  return a.startLine <= (b.endLine ?? b.startLine) && b.startLine <= (a.endLine ?? a.startLine);
}

/** Returns a key for an unordered pair of references. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}\n${b}` : `${b}\n${a}`;
}

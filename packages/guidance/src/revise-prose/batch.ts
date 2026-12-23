/**
 * Batch planning: partitioning the scanned file set into units that fit in one agent context.
 *
 * A batch is whole files rather than prose spans, because a subagent reads a file whole. It covers the scanned set
 * rather than the candidate-bearing subset, because a unit may not have any detector at all, and its violations are
 * then in files not nominated by any detector.
 *
 * A batch applies one rule set to every file in it, so files that still need different rules never share an ordinary
 * batch.
 */
import type { Batch, Candidate, ScannedFile } from './types.ts';

/**
 * Default ceiling on a batch's combined file bytes. Roughly 24k tokens of file content, which leaves a subagent room
 * for its rule set and the report that it composes.
 */
export const DEFAULT_BATCH_BUDGET = 96 * 1024;

/**
 * Partitions `files` into batches under `budget`, deterministically and in the order the sweep resolved them.
 *
 * Partitions the files by the rules that `unswept` lists for each, a file absent from it needing none, and packs each
 * partition apart, in the order of its first file. Every file shares one partition when `unswept` is omitted.
 *
 * Puts the recurring batches first. Groups files linked by a shared sentence into a component that a batch boundary
 * never crosses, so that one subagent adjudicates every copy of a sentence and two subagents never edit the same file.
 * A component's partition is the union of its files' rules. Packs components under the budget like any other batch,
 * and makes a single component that exceeds it into one oversized batch, because the grouping exists to prevent
 * splitting a component.
 *
 * Packs the remaining files by whole directory. A batch boundary falls on a directory boundary except when one
 * directory alone exceeds the budget.
 *
 * Throws when `budget` is not a positive integer, because a zero-byte batch is unsatisfiable rather than empty.
 */
export function planBatches(input: {
  files: readonly ScannedFile[];
  candidates: readonly Candidate[];
  budget?: number;
  unswept?: ReadonlyMap<string, readonly string[]>;
}): Batch[] {
  const budget = input.budget ?? DEFAULT_BATCH_BUDGET;
  if (!Number.isSafeInteger(budget) || budget <= 0) {
    throw new Error(`batch budget must be a positive integer, got ${budget}`);
  }

  const filesByPath = new Map(input.files.map((file) => [file.file, file]));
  const components = findRecurringComponents(input.candidates, filesByPath);
  const recurring = new Set(components.flatMap((component) => component.map((file) => file.file)));
  const batches: Batch[] = [];

  const recurringPartitions = partitionBy(components, (component) => listUnswept(input.unswept, component));
  for (const [unswept, partition] of recurringPartitions) {
    const runs = packGroups(partition, budget);
    for (const run of runs) {
      batches.push(composeBatch({ index: batches.length, files: run, recurring: true, unswept }));
    }
  }

  // A directory need not stay whole, so one that exceeds the budget is split before packing; only a component must
  // stay whole, which is why the two are prepared differently.
  const ordinary = input.files.filter((file) => !recurring.has(file.file));
  const ordinaryPartitions = partitionBy(ordinary, (file) => listUnswept(input.unswept, [file]));
  for (const [unswept, partition] of ordinaryPartitions) {
    const runs = packGroups(splitOversized(groupByDirectory(partition), budget), budget);
    for (const run of runs) {
      batches.push(composeBatch({ index: batches.length, files: run, recurring: false, unswept }));
    }
  }

  return batches;
}

// region | Helpers

/** Builds one batch from the files that it covers, summing their bytes. */
function composeBatch(input: {
  index: number;
  files: readonly ScannedFile[];
  recurring: boolean;
  unswept: readonly string[];
}): Batch {
  return {
    index: input.index,
    files: input.files.map((file) => file.file),
    bytes: input.files.reduce((total, file) => total + file.bytes, 0),
    recurring: input.recurring,
    unswept: input.unswept,
  };
}

/** Returns the directory part of a repository-relative path, or `.` for a file at the root. */
function directoryOf(file: string): string {
  const cut = file.lastIndexOf('/');
  return cut === -1 ? '.' : file.slice(0, cut);
}

/**
 * Groups the files linked by a shared recurring sentence into components, in the order the sweep resolved them.
 *
 * A sentence is the link because it is what an adjudicator rewrites, and one sentence receives two repairs when two
 * subagents adjudicate its copies independently. The link is transitive: When one file shares a sentence with a second
 * and another with a third, all three form one component, since separating them would assign one file to two
 * subagents.
 */
function findRecurringComponents(
  candidates: readonly Candidate[],
  filesByPath: ReadonlyMap<string, ScannedFile>,
): ScannedFile[][] {
  const filesBySentence = new Map<string, Set<string>>();
  for (const candidate of candidates) {
    const files = filesBySentence.get(candidate.sentence) ?? new Set<string>();
    files.add(candidate.file);
    filesBySentence.set(candidate.sentence, files);
  }

  const recurring = filesBySentence
    .values()
    .filter((files) => files.size >= 2)
    .toArray();
  const parent = new Map<string, string>();
  for (const files of recurring) {
    for (const file of files) parent.set(file, file);
  }

  function find(file: string): string {
    let node = file;
    while (parent.get(node) !== node) node = parent.get(node) ?? node;
    return node;
  }

  for (const files of recurring) {
    const linked = [...files];
    const first = linked[0];
    if (first === undefined) continue;
    for (const file of linked.slice(1)) parent.set(find(first), find(file));
  }

  // Keyed by root and filled in sweep order, so both the components and the files within each are deterministic.
  const components = new Map<string, ScannedFile[]>();
  for (const [path, file] of filesByPath) {
    if (!parent.has(path)) continue;
    const root = find(path);
    components.set(root, [...(components.get(root) ?? []), file]);
  }

  return components.values().toArray();
}

/** Lists, sorted and each once, the rules that `unswept` names for any of `files`. */
function listUnswept(
  unswept: ReadonlyMap<string, readonly string[]> | undefined,
  files: readonly ScannedFile[],
): string[] {
  return [...new Set(files.flatMap((file) => unswept?.get(file.file) ?? []))].toSorted();
}

/**
 * Groups items by the sorted rule list that `rulesOf` returns for each, in the order of each group's first item, and
 * returns each group with its rule list.
 */
function partitionBy<T>(items: readonly T[], rulesOf: (item: T) => string[]): Array<[string[], T[]]> {
  const partitions = new Map<string, [string[], T[]]>();
  for (const item of items) {
    const rules = rulesOf(item);
    const key = rules.join(',');
    const partition = partitions.get(key) ?? [rules, []];
    partition[1].push(item);
    partitions.set(key, partition);
  }
  return partitions.values().toArray();
}

/**
 * Splits the file list into consecutive runs sharing a directory, preserving the order in which the sweep resolved
 * them.
 */
function groupByDirectory(files: readonly ScannedFile[]): ScannedFile[][] {
  const groups: ScannedFile[][] = [];
  let directory: string | undefined;

  for (const file of files) {
    const own = directoryOf(file.file);
    if (own !== directory) {
      groups.push([]);
      directory = own;
    }
    groups.at(-1)?.push(file);
  }

  return groups;
}

/**
 * Packs groups into batches under `budget`, never splitting a group that fits. A group exceeding the budget on its own
 * becomes a batch of its own rather than an error: The group is the unit, and nothing smaller is one.
 */
function packGroups(groups: readonly ScannedFile[][], budget: number): ScannedFile[][] {
  const runs: ScannedFile[][] = [];
  let current: ScannedFile[] = [];
  let currentBytes = 0;

  function close(): void {
    if (current.length > 0) runs.push(current);
    current = [];
    currentBytes = 0;
  }

  for (const group of groups) {
    if (group.length === 0) continue;
    const groupBytes = group.reduce((total, file) => total + file.bytes, 0);

    if (groupBytes > budget) {
      close();
      runs.push([...group]);
      continue;
    }

    if (currentBytes + groupBytes > budget) close();
    current.push(...group);
    currentBytes += groupBytes;
  }

  close();
  return runs;
}

/**
 * Chunks any group exceeding `budget` into consecutive runs that fit, leaving the rest as they are. A single file over
 * the budget still forms a batch of its own, because nothing smaller than a file is a unit.
 */
function splitOversized(groups: readonly ScannedFile[][], budget: number): ScannedFile[][] {
  const prepared: ScannedFile[][] = [];

  for (const group of groups) {
    if (group.reduce((total, file) => total + file.bytes, 0) <= budget) {
      prepared.push([...group]);
      continue;
    }

    let chunk: ScannedFile[] = [];
    let chunkBytes = 0;
    for (const file of group) {
      if (chunk.length > 0 && chunkBytes + file.bytes > budget) {
        prepared.push(chunk);
        chunk = [];
        chunkBytes = 0;
      }
      chunk.push(file);
      chunkBytes += file.bytes;
    }
    if (chunk.length > 0) prepared.push(chunk);
  }

  return prepared;
}

// endregion | Helpers

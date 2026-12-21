/**
 * The stage 3 trace closure: the groups of closable untraced flows that one assessor each settles before the merge,
 * and the files that each group's dispatch reads.
 */
import path from 'node:path';

import { CommandError } from './command-error.ts';
import type { NamedLensReport } from './lens-reports.ts';
import type { TraceInput } from './run-record-schemas.ts';

/** The directory, inside the run directory, that holds each closure group's input. */
export const TRACE_INPUT_DIR = 'trace';

/** One group of flows that one closing read settles, named `{lens slug}-{nn}`. */
export interface TraceGroup {
  name: string;
  input: TraceInput;
  files: string[];
}

/** The closure groups, and the closable flows that do not name any closing file. */
export interface TraceGroups {
  groups: TraceGroup[];
  ungrouped: string[];
}

/**
 * Groups the closable flows of the reports by originating lens, category limit, and passing entries, then by
 * connected closing files: Two flows share a group when their closing files intersect. Groups are numbered per lens
 * slug, ordered by their first closing file. A closing file outside the export is `invalid-input`.
 */
export function buildTraceGroups(reports: readonly NamedLensReport[], exportedFiles: readonly string[]): TraceGroups {
  const exported = new Set(exportedFiles);
  const ungrouped: string[] = [];
  const byKey = new Map<string, Candidate[]>();
  for (const { name, report } of reports) {
    for (const [index, flow] of report.notTraced.entries()) {
      if (!flow.closableByRead) continue;
      const reference = `${name}#${index + 1}`;
      if (flow.closingFiles.length === 0) {
        ungrouped.push(reference);
        continue;
      }
      const outside = flow.closingFiles.filter((file) => !exported.has(file));
      if (outside.length > 0) {
        throw new CommandError(
          'invalid-input',
          `flow ${reference} names closing files outside the export: ${outside.join(', ')}`,
        );
      }
      const key = JSON.stringify([report.lens.path, report.categories, report.passing]);
      const candidate: Candidate = {
        lens: report.lens,
        categories: report.categories,
        passing: report.passing,
        flow: {
          flow: reference,
          file: flow.file,
          line: flow.line,
          description: flow.description,
          findings: flow.findings.map((id) => `${name}/${id}`),
          closingFiles: [...new Set(flow.closingFiles)].toSorted(),
        },
      };
      byKey.set(key, [...(byKey.get(key) ?? []), candidate]);
    }
  }
  const unnamed = byKey
    .values()
    .flatMap((candidates) => groupConnected(candidates))
    .map((candidates) => buildUnnamedGroup(candidates))
    .toArray()
    .toSorted((a, b) => compareStrings(a.slug, b.slug) || compareStrings(a.files[0] ?? '', b.files[0] ?? ''));
  const counts = new Map<string, number>();
  const groups = unnamed.map(({ slug, input, files }) => {
    const count = (counts.get(slug) ?? 0) + 1;
    counts.set(slug, count);
    return { name: `${slug}-${String(count).padStart(2, '0')}`, input, files };
  });
  return { groups, ungrouped };
}

// region | Helpers

/** One closable flow with the lens header of the report that raised it. */
interface Candidate {
  lens: TraceInput['lens'];
  categories: TraceInput['categories'];
  passing: TraceInput['passing'];
  flow: TraceInput['flows'][number];
}

/** Builds a group's input and its sorted closing files, with the slug of its lens. */
function buildUnnamedGroup(candidates: readonly Candidate[]): { slug: string; input: TraceInput; files: string[] } {
  const [first] = candidates;
  if (first === undefined) throw new Error('a closure group needs at least one flow');
  const files = [...new Set(candidates.flatMap(({ flow }) => flow.closingFiles))].toSorted();
  return {
    slug: path.basename(first.lens.path, '.md'),
    input: {
      lens: first.lens,
      categories: first.categories,
      passing: first.passing,
      flows: candidates.map(({ flow }) => flow),
    },
    files,
  };
}

/** Compares two strings by JavaScript's default string order. */
function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Splits the candidates into groups whose closing files connect them, each in its original order. */
function groupConnected(candidates: readonly Candidate[]): Candidate[][] {
  const parent = candidates.map((_candidate, index) => index);
  function find(index: number): number {
    let root = index;
    while (parent[root] !== root) root = parent[root] ?? root;
    return root;
  }
  const ownerOf = new Map<string, number>();
  for (const [index, { flow }] of candidates.entries()) {
    for (const file of flow.closingFiles) {
      const owner = ownerOf.get(file);
      if (owner === undefined) ownerOf.set(file, index);
      else parent[find(index)] = find(owner);
    }
  }
  const groups = new Map<number, Candidate[]>();
  for (const [index, candidate] of candidates.entries()) {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), candidate]);
  }
  return groups.values().toArray();
}

// endregion | Helpers

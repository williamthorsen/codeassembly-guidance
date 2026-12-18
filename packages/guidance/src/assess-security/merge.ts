import path from 'node:path';

import { CommandError } from './command-error.ts';
import { readResults } from './dispose.ts';
import { type Closure, type Confidence, type LensFinding, type Score, severityOf } from './input-schemas.ts';
import type { NamedLensReport } from './lens-reports.ts';
import type { MergedFile, MergedItem, RunRecord, UntracedFlow } from './schemas.ts';

/**
 * The groups of finding references that `--join` and `--keep-apart` name, and the earlier IDs that `--carry` gives to
 * the items that contain the named findings.
 */
export interface MergeDecisions {
  join: string[][];
  keepApart: string[][];
  carry: Array<{ id: string; reference: string }>;
}

/** The earlier run's final finding IDs, which `--carry` may give, and the number after which new items are numbered. */
export interface EarlierNumbering {
  findings: readonly string[];
  lastNumber: number;
}

/** The leads that the lens reports dismiss: those to mark as dismissed, and those that already had a disposition. */
export interface DismissalPlan {
  dismiss: Array<{ id: string; reason: string }>;
  skipped: string[];
}

/**
 * Joins the findings that report one flaw at one location into merged items and numbers the untraced flows. Every pair
 * of findings whose locations overlap must be decided by the groups in `decisions`; any undecided pair fails the merge
 * with `undecided-overlaps`, whose `groups` list the undecided findings by connected group. A flow that a report's
 * closure closed is not numbered: Each finding that depends on it takes the closure's restated score in place of its
 * own, and its merged item records the closure. In a retest, which passes the earlier run's numbering, each item that
 * contains a carried finding takes the earlier ID, and the other items are numbered after the earlier run's last
 * number.
 */
export function mergeFindings(
  reports: readonly NamedLensReport[],
  decisions: MergeDecisions,
  earlier?: EarlierNumbering,
): MergedFile {
  const closures = collectClosures(reports);
  const sources = listSources(reports, closures);
  const byReference = new Map(sources.map((source) => [source.reference, source]));
  checkDecisions(decisions, byReference);
  const joinGroupOf = new Map(decisions.join.flatMap((group, index) => group.map((reference) => [reference, index])));
  const keptApart = new Set(decisions.keepApart.flatMap((group) => listPairs(group).map(([a, b]) => pairKey(a, b))));
  const undecided = listPairs(sources).filter(
    ([a, b]) =>
      overlaps(a.finding, b.finding) &&
      !isJoined(joinGroupOf.get(a.reference), joinGroupOf.get(b.reference)) &&
      !keptApart.has(pairKey(a.reference, b.reference)),
  );
  if (undecided.length > 0) {
    throw new CommandError(
      'undecided-overlaps',
      'findings at overlapping locations need --join or --keep-apart before they can be merged',
      { groups: groupConnected(undecided).map((group) => group.map((source) => describeSource(source))) },
    );
  }
  const joined = decisions.join.map((group) => group.map((reference) => byReference.get(reference)).filter(isDefined));
  const singles = sources.filter((source) => !joinGroupOf.has(source.reference)).map((source) => [source]);
  const ordered = [...joined, ...singles]
    .map((group) => buildItem(group.toSorted((a, b) => a.order - b.order)))
    .toSorted(compareItems);
  const carriedIdOf = assignCarriedIds(ordered, decisions.carry, earlier);
  let lastNumber = earlier?.lastNumber ?? 0;
  const items = ordered.map((item, index) => {
    const carried = carriedIdOf.get(index);
    if (carried !== undefined) return { ...item, id: carried };
    lastNumber += 1;
    return { ...item, id: `M${String(lastNumber).padStart(2, '0')}` };
  });
  const itemOf = new Map(items.flatMap((item) => item.sources.map((reference) => [reference, item.id])));
  const closedItems = attachClosedFlows(items, closures, byReference, itemOf);
  return { items: closedItems, untraced: numberUntraced(reports, itemOf, closures), decisions };
}

/**
 * Collects the leads that the reports dismiss, with each report's reason, and checks each against the saved baseline
 * results: An unknown ID is `invalid-input`, and a result that already has a disposition other than `lead` is skipped.
 */
export function planDismissals(runDir: string, record: RunRecord, reports: readonly NamedLensReport[]): DismissalPlan {
  const reasons = new Map<string, string[]>();
  for (const { name, report } of reports) {
    for (const lead of report.dismissedLeads) {
      reasons.set(lead.id, [...(reasons.get(lead.id) ?? []), `${name}: ${lead.reason}`]);
    }
  }
  const saved = new Map(
    (record.baseline?.tools ?? [])
      .flatMap((tool) => (tool.output === null ? [] : readResults(path.join(runDir, tool.output)).results))
      .map((result) => [result.id, result]),
  );
  const plan: DismissalPlan = { dismiss: [], skipped: [] };
  for (const [id, leadReasons] of reasons) {
    const result = saved.get(id);
    if (result === undefined)
      throw new CommandError('invalid-input', `a lens report dismisses ${id}, which no saved result has`);
    if (result.disposition === 'lead') plan.dismiss.push({ id, reason: leadReasons.join('; ') });
    else plan.skipped.push(id);
  }
  return plan;
}

// region | Helpers

/** One finding of one report, with its reference, its place in reference order, and the scores that it carries. */
interface Source {
  reference: string;
  order: number;
  label: string;
  supplementary: boolean;
  finding: LensFinding;
  scores: Scored[];
}

/** A likelihood and impact with the condition on which they depend. */
interface Scored {
  likelihood: Score;
  impact: Score;
  condition: string | null;
}

/** One report's closure of one flow, with the name of the report that wrote it and the flow's dependent findings. */
interface RecordedClosure {
  report: string;
  closure: Closure;
  dependents: string[];
}

/** The closures of every report by flow reference, and each restated finding's scores by finding reference. */
interface Closures {
  byFlow: Map<string, RecordedClosure>;
  restated: Map<string, Scored[]>;
}

const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = { low: 0, medium: 1, high: 2 };

/**
 * Adds to the item of each finding that a closed flow names the closed flow, with the original scores of the item's
 * findings that the closure restated.
 */
function attachClosedFlows(
  items: readonly MergedItem[],
  closures: Closures,
  byReference: ReadonlyMap<string, Source>,
  itemOf: ReadonlyMap<string, string>,
): MergedItem[] {
  const closedOf = new Map<string, NonNullable<MergedItem['closedFlows']>>();
  for (const [flow, { report, closure, dependents }] of closures.byFlow) {
    if (!closure.closed) continue;
    const itemIds = new Set(dependents.map((finding) => itemOf.get(finding)).filter(isDefined));
    for (const itemId of itemIds) {
      const from = closure.findings
        .filter(({ finding }) => itemOf.get(finding) === itemId)
        .map(({ finding }) => {
          const original = byReference.get(finding)?.finding;
          if (original === undefined) throw new Error(`a closure restates ${finding}, which no source has`);
          const { likelihood, impact, condition } = original;
          return { finding, likelihood, impact, condition };
        });
      closedOf.set(itemId, [...(closedOf.get(itemId) ?? []), { flow, report, outcome: closure.outcome, from }]);
    }
  }
  return items.map((item) => {
    const closedFlows = closedOf.get(item.id);
    return closedFlows === undefined ? item : { ...item, closedFlows };
  });
}

/**
 * Maps the index of each ordered item that contains a carried finding to the earlier ID that it takes. A carry without
 * an earlier run, an ID that is not an earlier final finding, one ID on two items, and two IDs on one item are
 * `invalid-args`.
 */
function assignCarriedIds(
  items: ReadonlyArray<Omit<MergedItem, 'id'>>,
  carry: MergeDecisions['carry'],
  earlier: EarlierNumbering | undefined,
): Map<number, string> {
  if (carry.length === 0) return new Map();
  if (earlier === undefined) {
    throw new CommandError('invalid-args', '--carry needs an earlier run; run `earlier-run` first');
  }
  const finalIds = new Set(earlier.findings);
  const idOf = new Map<number, string>();
  const indexOf = new Map<string, number>();
  for (const { id, reference } of carry) {
    if (!finalIds.has(id)) {
      throw new CommandError('invalid-args', `the earlier run's report does not list the finding ${id}`);
    }
    const index = items.findIndex((item) => item.sources.includes(reference));
    const assigned = idOf.get(index);
    if (assigned !== undefined && assigned !== id) {
      throw new CommandError('invalid-args', `the item of ${reference} would carry both ${assigned} and ${id}`);
    }
    const carrier = indexOf.get(id);
    if (carrier !== undefined && carrier !== index) {
      throw new CommandError('invalid-args', `${id} would be carried by two items`);
    }
    idOf.set(index, id);
    indexOf.set(id, index);
  }
  return idOf;
}

/** Builds a merged item, without its ID, from sources in reference order. */
function buildItem(group: readonly Source[]): Omit<MergedItem, 'id'> {
  const winner = group.find((source) => !source.supplementary) ?? group[0];
  if (winner === undefined) throw new Error('a merged item needs at least one source');
  const severities: MergedItem['severities'] = [];
  const scores = group.flatMap((source) => source.scores.map((scored) => ({ reference: source.reference, ...scored })));
  for (const { reference, likelihood, impact, condition } of scores) {
    const same = severities.find(
      (severity) =>
        severity.likelihood === likelihood && severity.impact === impact && severity.condition === condition,
    );
    if (same === undefined) {
      severities.push({
        likelihood,
        impact,
        severity: severityOf(likelihood, impact),
        condition,
        sources: [reference],
      });
    } else if (!same.sources.includes(reference)) {
      same.sources.push(reference);
    }
  }
  return {
    label: winner.label,
    labels: [...new Set(group.map((source) => source.label))],
    sources: group.map((source) => source.reference),
    severities,
    file: winner.finding.file,
    startLine: winner.finding.startLine,
    endLine: winner.finding.endLine,
    flaw: winner.finding.flaw,
    confidence: findLowestConfidence(group),
    seenInPassing: group.every((source) => source.finding.seenInPassing),
  };
}

/**
 * Refuses an unknown reference, whether grouped or carried, a group of fewer than two, overlapping join groups, and a
 * pair both joined and kept apart.
 */
function checkDecisions(decisions: MergeDecisions, byReference: ReadonlyMap<string, Source>): void {
  const groups = [...decisions.join, ...decisions.keepApart];
  for (const reference of [...groups.flat(), ...decisions.carry.map((entry) => entry.reference)]) {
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

/**
 * Collects every report's closures and checks each against the flows: `invalid-input` for a flow closed twice, a flow
 * that no report has, a flow that a read cannot close, and a restated finding that the flow does not name.
 */
function collectClosures(reports: readonly NamedLensReport[]): Closures {
  const flows = new Map(
    reports.flatMap(({ name, report }) =>
      report.notTraced.map((flow, index): [string, { name: string; flow: (typeof report.notTraced)[number] }] => [
        `${name}#${index + 1}`,
        { name, flow },
      ]),
    ),
  );
  const byFlow = new Map<string, RecordedClosure>();
  const restated = new Map<string, Scored[]>();
  for (const { name, report } of reports) {
    const reportClosures = report.closures ?? [];
    for (const closure of reportClosures) {
      if (byFlow.has(closure.flow)) {
        throw new CommandError('invalid-input', `more than one report closes the flow ${closure.flow}`);
      }
      const target = flows.get(closure.flow);
      if (target === undefined) {
        throw new CommandError('invalid-input', `${name} closes ${closure.flow}, which no report has`);
      }
      if (!target.flow.closableByRead) {
        throw new CommandError('invalid-input', `${name} closes ${closure.flow}, which a read cannot close`);
      }
      const dependents = target.flow.findings.map((id) => `${target.name}/${id}`);
      for (const { finding, likelihood, impact, condition } of closure.findings) {
        if (!dependents.includes(finding)) {
          throw new CommandError('invalid-input', `${name} restates ${finding}, which ${closure.flow} does not name`);
        }
        restated.set(finding, [...(restated.get(finding) ?? []), { likelihood, impact, condition }]);
      }
      byFlow.set(closure.flow, { report: name, closure, dependents });
    }
  }
  return { byFlow, restated };
}

/** Orders items by file, start line, label, then first source reference. */
function compareItems(a: Omit<MergedItem, 'id'>, b: Omit<MergedItem, 'id'>): number {
  return (
    compareStrings(a.file, b.file) ||
    a.startLine - b.startLine ||
    compareStrings(a.label, b.label) ||
    compareStrings(a.sources[0] ?? '', b.sources[0] ?? '')
  );
}

/** Compares two strings by JavaScript's default string order. */
function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Describes an undecided finding with what an agent needs to decide it without opening the report. */
function describeSource(source: Source): Record<string, unknown> {
  const { file, startLine, endLine, flaw } = source.finding;
  return { reference: source.reference, label: source.label, file, startLine, endLine, flaw };
}

/** Returns the lowest confidence among the sources. */
function findLowestConfidence(group: readonly Source[]): Confidence {
  let lowest: Confidence = 'high';
  for (const { finding } of group) {
    if (CONFIDENCE_RANK[finding.confidence] < CONFIDENCE_RANK[lowest]) lowest = finding.confidence;
  }
  return lowest;
}

/** Groups the sources of the pairs into connected groups, each in reference order, ordered by their first source. */
function groupConnected(pairs: ReadonlyArray<readonly [Source, Source]>): Source[][] {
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
function isJoined(a: number | undefined, b: number | undefined): boolean {
  return a !== undefined && a === b;
}

/** Narrows out `undefined`. */
function isDefined<Value>(value: Value | undefined): value is Value {
  return value !== undefined;
}

/** Returns every unordered pair of the values, in order. */
function listPairs<Value>(values: readonly Value[]): Array<[Value, Value]> {
  return values.flatMap((a, index) => values.slice(index + 1).map((b): [Value, Value] => [a, b]));
}

/**
 * Lists every finding of every report in reference order: reports by name, then each report's findings in order. A
 * finding that a closure restates carries the restated scores in place of its own.
 */
function listSources(reports: readonly NamedLensReport[], closures: Closures): Source[] {
  return reports
    .flatMap(({ name, report }) =>
      report.findings.map((finding) => {
        const reference = `${name}/${finding.id}`;
        const { likelihood, impact, condition } = finding;
        return {
          reference,
          label: `${report.lens.label} ${finding.entry}`,
          supplementary: report.lens.standard === 'Supplementary',
          finding,
          scores: closures.restated.get(reference) ?? [{ likelihood, impact, condition }],
        };
      }),
    )
    .map((source, order) => ({ ...source, order }));
}

/**
 * Numbers the untraced flows of every report that no closure closed, with the merged items of the findings that each
 * one names and the closure that did not close it.
 */
function numberUntraced(
  reports: readonly NamedLensReport[],
  itemOf: ReadonlyMap<string, string>,
  closures: Closures,
): UntracedFlow[] {
  return reports
    .flatMap(({ name, report }) =>
      report.notTraced.map((flow, index) => ({ name, flow, closure: closures.byFlow.get(`${name}#${index + 1}`) })),
    )
    .filter(({ closure }) => closure?.closure.closed !== true)
    .map(({ name, flow, closure }, index) => ({
      id: `U${String(index + 1).padStart(2, '0')}`,
      report: name,
      file: flow.file,
      line: flow.line,
      description: flow.description,
      items: [...new Set(flow.findings.map((id) => itemOf.get(`${name}/${id}`)).filter(isDefined))],
      closableByRead: flow.closableByRead,
      ...(closure !== undefined && { closure: { report: closure.report, outcome: closure.closure.outcome } }),
    }));
}

/** Returns whether two findings name the same file and line ranges that intersect. */
function overlaps(a: LensFinding, b: LensFinding): boolean {
  if (a.file !== b.file) return false;
  return a.startLine <= (b.endLine ?? b.startLine) && b.startLine <= (a.endLine ?? a.startLine);
}

/** Returns a key for an unordered pair of references. */
function pairKey(a: string, b: string): string {
  return a < b ? `${a}\n${b}` : `${b}\n${a}`;
}

// endregion | Helpers

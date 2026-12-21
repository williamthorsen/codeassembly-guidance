import {
  type DispositionRecord,
  type EffectId,
  type OutcomeId,
  type Report,
  type ReportRecord,
  type SolutionRecord,
  STAGE_IDS,
  type StageId,
} from './schema.ts';

export const STAGES: readonly { id: StageId; label: string }[] = [
  { id: 'assessed', label: 'Assessed' },
  { id: 'triaged', label: 'Triaged' },
  { id: 'prototyped', label: 'Prototyped' },
  { id: 'developed', label: 'Developed' },
];

export const STATUS_IDS = ['open', 'planned', 'prototyped', 'fixed', 'deferred', 'declined'] as const;

export type StatusId = (typeof STATUS_IDS)[number];

export const STATUSES: readonly { id: StatusId; label: string; definition: string }[] = [
  { id: 'open', label: 'Open', definition: 'Triage has not disposed of it.' },
  { id: 'planned', label: 'Planned', definition: 'A ticket covers it.' },
  { id: 'prototyped', label: 'Prototyped', definition: 'A prototype shows the solution.' },
  { id: 'fixed', label: 'Fixed', definition: 'The solution is merged.' },
  { id: 'deferred', label: 'Deferred', definition: 'Triage postponed the decision.' },
  { id: 'declined', label: 'Declined', definition: 'Triage decided against it.' },
];

export const OUTCOMES: readonly { id: OutcomeId; label: string }[] = [
  { id: 'failed', label: 'Failed' },
  { id: 'friction', label: 'Completed with friction' },
  { id: 'completed', label: 'Completed' },
  { id: 'not-exercised', label: 'Not exercised' },
];

/** Orders ids and names the same way on every machine, with `F2` before `F10`. */
export const compareIds: (first: string, second: string) => number = new Intl.Collator('en', { numeric: true }).compare;

type Finding = Report['findings'][number];

/** What a subject's records say about it at one stage. */
export interface RecordFold {
  disposition: DispositionRecord | null;
  solutions: SolutionRecord[];
  solution: SolutionRecord | null;
  status: StatusId;
}

export interface FindingView extends Finding {
  reach: number;
  lenses: string[];
  status: StatusId;
}

export type GroupingView = Report['groupings'][number] & RecordFold & { findings: string[] };

export type IdeaView = Report['ideas'][number] & RecordFold;

export type UseCaseView = Report['useCases'][number] & { findings: string[] };

export interface ReportCounts {
  findings: number;
  ideas: number;
  useCases: number;
  byEffect: Record<EffectId, number>;
  byStatus: Record<StatusId, number>;
  byOutcome: Record<OutcomeId, number>;
}

/** A report as it stands at one stage: the object that the page shows, embeds, and copies. */
export type ReportView = Omit<Report, 'findings' | 'groupings' | 'ideas' | 'useCases'> & {
  findings: FindingView[];
  groupings: GroupingView[];
  ideas: IdeaView[];
  useCases: UseCaseView[];
  title: string;
  stage: StageId;
  counts: ReportCounts;
};

/** Groups items by a key function, keeping the order in which each key first appears; an item may take several keys. */
export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string | readonly string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const key of [keyOf(item)].flat()) {
      const group = groups.get(key) ?? [];
      group.push(item);
      groups.set(key, group);
    }
  }
  return groups;
}

/** Returns the stage of the report's latest-staged record, or `assessed` when the report has no records. */
export function latestStage(report: Pick<Report, 'records'>): StageId {
  const reached = Math.max(0, ...report.records.map((record) => stageIndex(record.stage)));
  return STAGE_IDS[reached] ?? 'assessed';
}

/** Returns whether `stage` is at or before the report's latest stage. */
export function isStageReached(report: Pick<Report, 'records'>, stage: StageId): boolean {
  return stageIndex(stage) <= stageIndex(latestStage(report));
}

/**
 * Builds the report as it stood at one stage, reading and keeping only the records at or before that stage: findings
 * ranked by effect, then reach, then id, and each grouping's, idea's, and ungrouped finding's status derived from its
 * records; a grouped finding takes its grouping's status.
 */
export function viewAt(report: Report, stage: StageId = latestStage(report)): ReportView {
  const reached = report.records.filter((record) => stageIndex(record.stage) <= stageIndex(stage));
  const records = reached.toSorted((first, second) => stageIndex(first.stage) - stageIndex(second.stage));
  const effectRank = new Map(report.vocabulary.effects.map((effect, index) => [effect.id, index]));
  const lensIds = report.lenses.map((lens) => lens.id);

  const groupings: GroupingView[] = report.groupings.map((grouping) => ({
    ...grouping,
    ...foldRecords(records, grouping.id),
    findings: report.findings.filter((finding) => finding.grouping === grouping.id).map((finding) => finding.id),
  }));
  const statusOfGrouping = new Map(groupings.map((grouping) => [grouping.id, grouping.status]));

  const findings: FindingView[] = report.findings
    .map((finding) => ({
      ...finding,
      reach: finding.useCases.length,
      lenses: lensIds.filter((id) => finding.sources.some((source) => source.startsWith(id))),
      status:
        finding.grouping === undefined
          ? foldRecords(records, finding.id).status
          : (statusOfGrouping.get(finding.grouping) ?? 'open'),
    }))
    .toSorted(
      (first, second) =>
        (effectRank.get(first.effect) ?? 0) - (effectRank.get(second.effect) ?? 0) ||
        second.reach - first.reach ||
        compareIds(first.id, second.id),
    );

  const useCases: UseCaseView[] = report.useCases.map((useCase) => ({
    ...useCase,
    findings: findings.filter((finding) => finding.useCases.includes(useCase.id)).map((finding) => finding.id),
  }));
  const ideas: IdeaView[] = report.ideas.map((idea) => ({ ...idea, ...foldRecords(records, idea.id) }));

  return {
    ...report,
    findings,
    groupings,
    ideas,
    useCases,
    records: reached,
    title: `${report.subject.product}: Usability report`,
    stage,
    counts: countAll(report, findings, useCases),
  };
}

// region | Helpers

/** Counts the view's entries, with every effect, status, and outcome present, zero included. */
function countAll(report: Report, findings: readonly FindingView[], useCases: readonly UseCaseView[]): ReportCounts {
  const byEffect: Record<EffectId, number> = { blocks: 0, slows: 0, confuses: 0, polish: 0 };
  const byStatus: Record<StatusId, number> = { open: 0, planned: 0, prototyped: 0, fixed: 0, deferred: 0, declined: 0 };
  const byOutcome: Record<OutcomeId, number> = { failed: 0, friction: 0, completed: 0, 'not-exercised': 0 };
  for (const finding of findings) {
    byEffect[finding.effect] += 1;
    byStatus[finding.status] += 1;
  }
  for (const useCase of useCases) {
    byOutcome[useCase.outcome] += 1;
  }
  return {
    findings: findings.length,
    ideas: report.ideas.length,
    useCases: useCases.length,
    byEffect,
    byStatus,
    byOutcome,
  };
}

/**
 * Derives one subject's disposition, solution history, and status from records already sorted by stage. The latest
 * disposition sets the status, and a solution at `prototyped` or `developed` then overrides it; a solution at
 * `triaged` is the proposed solution and leaves the status as it is.
 */
function foldRecords(records: readonly ReportRecord[], subject: string): RecordFold {
  const own = records.filter((record) => record.subject === subject);
  const disposition = own.findLast((record) => record.type === 'disposition') ?? null;
  const solutions = own.filter((record) => record.type === 'solution');
  const solution = solutions.at(-1) ?? null;
  let status: StatusId = 'open';
  if (disposition !== null) status = disposition.disposition === 'ticket' ? 'planned' : disposition.disposition;
  const built = solutions.findLast((record) => record.stage !== 'triaged');
  if (built?.stage === 'prototyped') status = 'prototyped';
  if (built?.stage === 'developed') status = 'fixed';
  return { disposition, solutions, solution, status };
}

/** Returns the position of a stage in `STAGE_IDS`. */
function stageIndex(stage: StageId): number {
  return STAGE_IDS.indexOf(stage);
}

// endregion | Helpers

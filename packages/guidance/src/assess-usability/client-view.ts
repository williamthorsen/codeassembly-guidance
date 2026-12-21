import type { ReportView, StatusId } from './model.ts';
import type { EffectId, StageId } from './schema.ts';

/** A finding as a client reads it: what was found, where, and the change that addresses it. */
export interface ClientFinding {
  id: string;
  effect: EffectId;
  title: string;
  where: string;
  observed: string;
  expected: string;
  reach: number;
  change: string | null;
  status: StatusId;
}

/** A grouping as a client reads it: one change, the findings that it addresses, and how far it has come. */
export interface ClientChange {
  id: string;
  number: number;
  title: string;
  findings: string[];
  solution: string | null;
  demo: string | null;
  status: StatusId;
}

/**
 * The part of a report that a client sees: the object that the client page shows and embeds, and that the prototype
 * drawer reads. It holds only the fields that it names, so that a field added to the report does not reach a client.
 */
export interface ClientView {
  title: string;
  subject: { product: string; assessedOn: string; medium: string };
  stage: StageId;
  summary: string | null;
  scope: string | null;
  limits: string[];
  effects: { id: EffectId; label: string; definition: string }[];
  reach: string;
  counts: {
    findings: number;
    byEffect: Record<EffectId, number>;
    addressed: number;
    changes: number;
    changesByStatus: Record<StatusId, number>;
  };
  findings: ClientFinding[];
  changes: ClientChange[];
}

/** Builds the client view of a report's view at one stage. */
export function clientViewOf(view: ReportView): ClientView {
  const { subject, vocabulary, counts } = view;
  const changesByStatus: Record<StatusId, number> = {
    open: 0,
    planned: 0,
    prototyped: 0,
    fixed: 0,
    deferred: 0,
    declined: 0,
  };
  for (const grouping of view.groupings) {
    changesByStatus[grouping.status] += 1;
  }
  return {
    title: view.title,
    subject: { product: subject.product, assessedOn: subject.assessedOn, medium: subject.medium },
    stage: view.stage,
    summary: view.client?.summary ?? null,
    scope: view.client?.scope ?? null,
    limits: [...(view.client?.limits ?? [])],
    effects: vocabulary.effects.map((effect) => ({
      id: effect.id,
      label: effect.label,
      definition: effect.definition,
    })),
    reach: vocabulary.reach,
    counts: {
      findings: counts.findings,
      byEffect: { ...counts.byEffect },
      addressed: view.findings.filter((finding) => finding.grouping !== undefined).length,
      changes: view.groupings.length,
      changesByStatus,
    },
    findings: view.findings.map((finding) => ({
      id: finding.id,
      effect: finding.effect,
      title: finding.title,
      where: finding.where,
      observed: finding.observed,
      expected: finding.expected,
      reach: finding.reach,
      change: finding.grouping ?? null,
      status: finding.status,
    })),
    changes: view.groupings.map((grouping, index) => ({
      id: grouping.id,
      number: index + 1,
      title: grouping.title,
      findings: [...grouping.findings],
      solution: grouping.solution?.text ?? null,
      demo: grouping.solutions.findLast((solution) => solution.demo !== undefined)?.demo ?? null,
      status: grouping.status,
    })),
  };
}

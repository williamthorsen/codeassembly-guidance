/**
 * Classifies each probed scope, scores the ones that are ranked, and orders the entries: never-assessed scopes first,
 * then scored scopes by how far past due each is.
 */
import type { LastRun, ProbeScope, ProbeSignalConfig } from './probe-schema.ts';
import type { AssessmentRun } from './schema.ts';
import { type OpenRunTicket, toIssueUrl } from './ticket-state.ts';

/** A scope's standing: ranked (`never-assessed`, `scored`) or set apart (`pending`, `gated`, `missing`). */
export type RankStatus = 'gated' | 'missing' | 'never-assessed' | 'pending' | 'scored';

/** One signal of an entry: its measurement, its threshold, and their ratio, each null when unknown. */
export interface RankSignal {
  name: string;
  value: number | null;
  threshold: number;
  ratio: number | null;
  detail?: string;
}

/** One scope of one kind in one repository, as `rank` reports it. */
export interface RankEntry {
  repository: string;
  kind: string;
  /** The skill that the kind's policy names, which the kind's assessment tickets run. */
  skill: string;
  scope: string;
  status: RankStatus;
  score: number | null;
  due: boolean;
  signals: RankSignal[];
  lastRun: LastRun | null;
  /** The ledger record of the last run, or null when the probe does not read the ledger. */
  lastRecord: AssessmentRun | null;
  /** The path at which `lastRecord` was taken, when the scope has since moved. */
  movedFrom?: string;
}

/** The state of the ticket that a scope's last run cites. */
export type LastTicketState = 'closed' | 'none' | 'open' | 'unknown';

/** What `classifyScope` reads about one scope. */
export interface ScopeInput {
  repository: string;
  kind: string;
  skill: string;
  probed: ProbeScope;
  signals: Readonly<Record<string, ProbeSignalConfig>>;
  /** The open run tickets of the repository, or undefined when they could not be listed. */
  openTickets: readonly OpenRunTicket[] | undefined;
  lastTicket: LastTicketState;
}

/** The statuses that the ranking orders; the others are listed apart. */
export const RANKED_STATUSES: ReadonlySet<RankStatus> = new Set(['never-assessed', 'scored']);

/** Builds one scope's entry, with its status, its signals, and its score. */
export function classifyScope(input: ScopeInput): RankEntry {
  const { probed } = input;
  const signals = scoreSignals(probed, input.signals);
  const ratios = signals.map((signal) => signal.ratio).filter((ratio) => ratio !== null);
  const score = ratios.length === 0 ? null : Math.max(...ratios);
  const status = decideStatus(input);
  return {
    repository: input.repository,
    kind: input.kind,
    skill: input.skill,
    scope: probed.scope,
    status,
    score: status === 'scored' ? score : null,
    due: status === 'scored' && score !== null && score >= 1,
    signals,
    lastRun: probed.lastRun,
    lastRecord: probed.lastRecord ?? null,
    ...(probed.movedFrom !== undefined && { movedFrom: probed.movedFrom }),
  };
}

/** Orders ranked entries: never-assessed first, then by score descending with null last, then by name. */
export function orderEntries(entries: readonly RankEntry[]): RankEntry[] {
  return entries.toSorted((a, b) => {
    const neverFirst = Number(b.status === 'never-assessed') - Number(a.status === 'never-assessed');
    if (neverFirst !== 0) return neverFirst;
    if (a.score !== b.score) {
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      return b.score - a.score;
    }
    return compareNames(a, b);
  });
}

/** Orders entries by repository, kind, and scope. */
export function compareNames(a: RankEntry, b: RankEntry): number {
  return a.repository.localeCompare(b.repository) || a.kind.localeCompare(b.kind) || a.scope.localeCompare(b.scope);
}

// region | Helpers

/** Decides a scope's status in the order missing, gated, pending, never-assessed, scored. */
function decideStatus(input: ScopeInput): RankStatus {
  const { probed } = input;
  if (!probed.exists) return 'missing';
  const { lastRun } = probed;
  if (lastRun !== null && input.lastTicket === 'open') return 'gated';
  const cited = lastRun?.ticket === undefined ? undefined : toIssueUrl(lastRun.ticket, input.repository);
  const units = new Set([probed.scope, probed.movedFrom]);
  const pending = input.openTickets?.some((ticket) => units.has(ticket.unit) && ticket.url !== cited) ?? false;
  if (pending) return 'pending';
  return lastRun === null ? 'never-assessed' : 'scored';
}

/** Pairs each policy signal with the probe's measurement; a signal that the probe omits is unknown. */
function scoreSignals(probed: ProbeScope, signals: Readonly<Record<string, ProbeSignalConfig>>): RankSignal[] {
  return Object.entries(signals)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, { threshold }]) => {
      const measurement = probed.signals[name];
      const value = measurement?.value ?? null;
      return {
        name,
        value,
        threshold,
        ratio: value === null ? null : value / threshold,
        ...(measurement?.detail !== undefined && { detail: measurement.detail }),
      };
    });
}

// endregion | Helpers

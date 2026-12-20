/** The retest's follow-up rows: one per earlier finding that the reviewer answers before the seal. */
import { type ChainRun, type FindingStatus, foldChain, UNRESOLVED_STATUSES } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import type { Location } from './input-schemas.ts';
import { withFindingLocations } from './locations.ts';
import type { MergedItem } from './merge-schemas.ts';
import type { ObservationEvidence } from './observation-evidence.ts';
import type { QueueEntry } from './queue-input-schemas.ts';
import type { FollowUpRow } from './queue-schemas.ts';
import type { FollowUpOutcome, StoredRecordOf } from './records-schemas.ts';

/** Everything from which `buildFollowUpRows` derives the rows. */
export interface FollowUpInputs {
  /** The chain, ordered from its first review to this run. */
  chain: readonly ChainRun[];
  items: readonly MergedItem[];
  /** The run's recommendation for each finding row, by row ID. */
  recommendationOf: ReadonlyMap<string, Omit<QueueEntry, 'row'>>;
}

/**
 * Builds a follow-up row for each unresolved finding of the chain before this run, and for each resolved one that
 * `match` links to a finding row, in finding order. A duplicate gets none.
 */
export function buildFollowUpRows(inputs: FollowUpInputs): FollowUpRow[] {
  const { chain } = inputs;
  const head = chain.at(-1);
  if (head === undefined || chain.length < 2) return [];
  const earlier = chain.slice(0, -1);
  const findings = foldChain(earlier);
  const linkOf = indexLinks(inputs.items, head);
  const duplicateOf = new Map(findings.map(({ finding, duplicateOf: target }) => [finding, target]));
  for (const followUp of head.index.followUps.values()) duplicateOf.set(followUp.finding, followUp.duplicateOf);
  return findings
    .filter(({ finding, status }) => UNRESOLVED_STATUSES.has(status) || linkOf.get(finding)?.kind === 'link')
    .map((finding): FollowUpRow => {
      const match = linkOf.get(finding.finding);
      const link =
        match === undefined
          ? null
          : { ...match, ...(match.row === null ? NO_DECISION : decideLink(match.row, head, inputs.recommendationOf)) };
      const candidates = findings
        .map(({ finding: id }) => id)
        .filter((id) => id !== finding.finding && duplicateOf.get(id) === null);
      const followUp = head.index.followUps.get(finding.finding);
      return {
        type: 'follow-up',
        id: finding.finding,
        status: finding.status,
        severity: finding.severity,
        originCommit: finding.originCommit,
        evidence: findOriginEvidence(finding, earlier).evidence,
        required: UNRESOLVED_STATUSES.has(finding.status),
        link,
        allowed: [...listLinkOutcomes(link), ...listDuplicateOutcome(candidates)],
        prefill: decidePrefill(link),
        followUp:
          followUp === undefined
            ? null
            : {
                outcome: followUp.outcome,
                observation: followUp.observation,
                duplicateOf: followUp.duplicateOf,
                reason: followUp.reason,
                reviewer: followUp.by.name,
              },
        recommendation: null,
      };
    });
}

/**
 * Returns the evidence that the seal of a finding's origin run copied, with the client-facing locations of the text
 * that the run recorded on the minted observation, and that text, or null when the run recorded none.
 */
export function findOriginEvidence(
  finding: FindingStatus,
  chain: readonly ChainRun[],
): { evidence: ObservationEvidence & { locations: Location[] }; text: StoredRecordOf<'finding-text'> | null } {
  const run = chain.find(({ index }) => index.manifest.runId === finding.originRun);
  const minted = run?.index.seal?.minted.find((entry) => entry.finding === finding.finding);
  if (run === undefined || minted === undefined) {
    throw new CommandError('invalid-records', `the chain does not contain the seal that minted ${finding.finding}`);
  }
  const text = run.index.texts.get(minted.observation) ?? null;
  return { evidence: withFindingLocations(minted.evidence, text), text };
}

// region | Helpers

type Link = NonNullable<FollowUpRow['link']>;

const NO_DECISION = { decision: null, source: null } as const;

/**
 * Decides a linked observation: by its ruling in force, or before one by its finding row's recommendation. A
 * consolidated observation decides nothing, because its flaw is reported by the observations that absorb it.
 */
function decideLink(
  row: string,
  head: ChainRun,
  recommendationOf: ReadonlyMap<string, Omit<QueueEntry, 'row'>>,
): Pick<Link, 'decision' | 'source'> {
  const ruling = head.index.rulings.get(`O${row.slice(1)}`);
  if (ruling?.ruling.decision === 'consolidated') return NO_DECISION;
  if (ruling !== undefined) return { decision: ruling.ruling.decision, source: 'ruling' };
  const recommendation = recommendationOf.get(row);
  if (recommendation === undefined || recommendation.disposition === 'consolidated') return NO_DECISION;
  return { decision: recommendation.disposition === 'rejected' ? 'rejected' : 'confirmed', source: 'recommendation' };
}

/**
 * Returns the outcome that the evidence settles: `open` for a confirmed observation and `not-retested` outside the
 * export. A rejected observation settles nothing, because only the reviewer tells `fixed` from `false-positive`.
 */
function decidePrefill(link: Link | null): FollowUpRow['prefill'] {
  if (link?.kind === 'outside-export') return { outcome: 'not-retested', reason: link.reason ?? 'outside the export' };
  if (link !== null && link.row !== null && link.decision === 'confirmed') {
    return { outcome: 'open', reason: `${link.row} confirms the flaw at this commit.` };
  }
  return null;
}

/**
 * Indexes each earlier finding's match in this run by finding ID: the links and the findings outside the export from
 * the match records, and the carried observations from the merged items.
 */
function indexLinks(items: readonly MergedItem[], head: ChainRun): Map<string, Omit<Link, 'decision' | 'source'>> {
  const links = new Map<string, Omit<Link, 'decision' | 'source'>>();
  for (const { kind, finding, observation, reason } of head.index.matches) {
    const row = observation === null ? null : `M${observation.slice(1)}`;
    links.set(finding, { kind, row, reason });
  }
  for (const item of items) {
    if (item.carried !== undefined) links.set(item.carried.finding, { kind: 'carried', row: item.id, reason: null });
  }
  return links;
}

/** Returns `duplicate-of` with the findings that it may name, or nothing when there are none. */
function listDuplicateOutcome(candidates: readonly string[]): FollowUpRow['allowed'] {
  if (candidates.length === 0) return [];
  return [{ outcome: 'duplicate-of', condition: `when the flaw is that of ${candidates.join(', ')}` }];
}

/** Returns the outcomes that the link allows, each with the condition on which it depends. */
function listLinkOutcomes(link: Link | null): FollowUpRow['allowed'] {
  if (link === null) {
    const named = 'an observation of this run that reports the flaw';
    return [
      { outcome: 'open', condition: `when the follow-up names ${named}, and it is confirmed` },
      { outcome: 'fixed', condition: `when the follow-up names ${named}, and it is rejected` },
      { outcome: 'false-positive', condition: `when the follow-up names ${named}, and it is rejected` },
      { outcome: 'not-retested', condition: "when this run does not retest the flaw's code" },
    ];
  }
  if (link.row === null) return [{ outcome: 'not-retested', condition: null }];
  const outcomes: Array<[FollowUpOutcome, 'confirmed' | 'rejected']> = [
    ['open', 'confirmed'],
    ['fixed', 'rejected'],
    ['false-positive', 'rejected'],
  ];
  const { row, decision } = link;
  return outcomes
    .filter(([, needed]) => decision === null || decision === needed)
    .map(([outcome, needed]) => ({ outcome, condition: decision === null ? `when ${row} is ${needed}` : null }));
}

// endregion | Helpers

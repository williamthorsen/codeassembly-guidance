/**
 * Folds the chain of a security review and its retests into each finding's status. Every reader that needs a
 * finding's status, severity, or regression calls `readChainStatus` or `foldChain`, so that each one derives it from
 * the same records.
 */
import path from 'node:path';

import { CommandError } from './command-error.ts';
import { type Position, type Severity, severityOf, type Weakness } from './input-schemas.ts';
import { indexRun, readRunRecords, RECORDS_FILE, type RunIndex } from './records-file.ts';
import type { FollowUpOutcome, StoredRecord, StoredRecordOf } from './records-schemas.ts';
import type { ScoredSeverity } from './schemas.ts';

/** One run of a chain, with its records and their index. */
export interface ChainRun {
  runDir: string;
  records: readonly StoredRecord[];
  index: RunIndex;
}

/** The client's acceptance of an unresolved finding's risk, as it stands at the head of the chain. */
export interface FindingAcceptance {
  /** `held` while the finding's current severity is the one accepted, and `stale` while it differs. */
  state: 'held' | 'stale';
  /** The severity that the client accepted. */
  severity: Severity;
  decidedBy: string;
  decidedOn: string;
  /** The run that holds the acceptance record, and the record's ID in it. */
  runId: string;
  record: string;
  /** Whether an unsealed head recorded the acceptance. */
  draft: boolean;
}

/** The client-facing text of a finding that the reviewer approved, as it stands at the head of the chain. */
export interface FindingText {
  title: string;
  description: string;
  attackPath: string;
  fix: string;
  /** Every location that the client was given, the primary location first, when the reviewer approved them. */
  locations?: Position[];
  /** The weakness that the client was given, when the reviewer approved one. */
  weakness?: Weakness;
  /** The run that holds the text record, and the record's ID in it. */
  runId: string;
  record: string;
  /** Whether an unsealed head recorded the text. */
  draft: boolean;
}

/** A finding's state at the head of the chain. */
export interface FindingStatus {
  finding: string;
  status: FollowUpOutcome;
  /** The current severity: null for a finding that is fixed, a false positive, or a duplicate. */
  severity: ScoredSeverity | null;
  /** The severity at the end of the run before the head, or null for a finding that the head mints. */
  earlierSeverity: ScoredSeverity | null;
  regressed: boolean;
  duplicateOf: string | null;
  originRun: string;
  originCommit: string;
  /** The observation that the finding's latest outcome cites, or that minted it, with the run that holds it. */
  observation: { runId: string; observation: string } | null;
  /** Whether an unsealed head's drafts decide the status. */
  draft: boolean;
  /** The client's acceptance in force, or null: An acceptance lapses when a follow-up resolves the finding. */
  acceptance: FindingAcceptance | null;
  /**
   * The text in force: the one on the confirmed observation that the finding's status rests on, or else the latest
   * one that an earlier run of the chain approved; null when no run approved one.
   */
  text: FindingText | null;
}

/**
 * Returns the finding's text in force when the run `runId`, which holds the evidence that a reader shows, approved it,
 * so that the text's locations replace that evidence's; null otherwise.
 */
export function findApprovedText(status: Pick<FindingStatus, 'text'>, runId: string): FindingText | null {
  return status.text?.runId === runId ? status.text : null;
}

/** The state of the chain whose head is a run directory. */
export interface ChainStatus {
  runId: string;
  sealed: boolean;
  findings: FindingStatus[];
}

/** A finding that a seal would mint from a confirmed observation that no follow-up cites. */
export interface PlannedFinding {
  finding: string;
  observation: string;
}

/** The statuses that leave a finding unresolved, which every later run must follow up. */
export const UNRESOLVED_STATUSES: ReadonlySet<FollowUpOutcome> = new Set(['open', 'not-retested']);

/**
 * Folds a chain, ordered from its first review to its head, into each finding's state. Only the head may be unsealed;
 * its drafts and the findings that its seal would mint are folded with `draft: true`.
 */
export function foldChain(chain: readonly ChainRun[]): FindingStatus[] {
  const states = new Map<string, FindingState>();
  let earlierSeverities = new Map<string, ScoredSeverity | null>();
  for (const [position, run] of chain.entries()) {
    const isHead = position === chain.length - 1;
    const isDraft = isHead && run.index.seal === undefined;
    if (isHead) earlierSeverities = new Map(states.entries().map(([finding, state]) => [finding, state.severity]));
    const { runId, commit } = run.index.manifest;
    for (const acceptance of run.index.acceptances.values()) {
      const state = states.get(acceptance.finding);
      if (state === undefined) {
        throw new CommandError('invalid-records', `${run.runDir}: an acceptance names ${acceptance.finding}, unknown`);
      }
      state.acceptance = acceptance.decision === 'accepted' ? { record: acceptance, runId, draft: isDraft } : null;
    }
    for (const followUp of run.index.followUps.values()) {
      const state = states.get(followUp.finding);
      if (state === undefined) {
        throw new CommandError('invalid-records', `${run.runDir}: a follow-up names ${followUp.finding}, unknown`);
      }
      applyFollowUp(state, followUp, run.index, runId);
      state.text = findText(run.index, followUp.observation, runId, isDraft) ?? state.text;
      state.draft = isDraft;
    }
    const minted = run.index.seal === undefined ? planMint(run.index, states.keys().toArray()) : run.index.seal.minted;
    for (const { finding, observation } of minted) {
      states.set(finding, {
        finding,
        outcomes: ['open'],
        severity: findConfirmedSeverity(run.index, observation),
        duplicateOf: null,
        originRun: runId,
        originCommit: commit,
        observation: { runId, observation },
        draft: isDraft,
        acceptance: null,
        text: findText(run.index, observation, runId, isDraft) ?? null,
      });
    }
  }
  return states
    .values()
    .map((state) => ({
      finding: state.finding,
      status: state.outcomes.at(-1) ?? 'open',
      severity: state.severity,
      earlierSeverity: earlierSeverities.get(state.finding) ?? null,
      regressed: isRegressed(state.outcomes),
      duplicateOf: state.duplicateOf,
      originRun: state.originRun,
      originCommit: state.originCommit,
      observation: state.observation,
      draft: state.draft,
      acceptance: describeAcceptance(state),
      text: state.text,
    }))
    .toArray()
    .toSorted((left, right) => compareFindingIds(left.finding, right.finding));
}

/** Returns the number of an ID such as `M07` or `O12`. */
export function parseFindingNumber(id: string): number {
  return Number(id.slice(1));
}

/**
 * Returns the findings that sealing a run would mint: each confirmed observation that no follow-up in force cites, in
 * observation order. The finding `M{nn}` takes the number of its observation `O{nn}`, which is also the number of the
 * observation's queue row. An observation whose number already names one of `chainFindings` is `invalid-records`.
 */
export function planMint(index: RunIndex, chainFindings: readonly string[]): PlannedFinding[] {
  const cited = new Set(index.followUps.values().map((followUp) => followUp.observation));
  const planned = index.observations
    .keys()
    .filter((observation) => !cited.has(observation) && findConfirmedSeverity(index, observation) !== null)
    .toArray()
    .toSorted(compareFindingIds)
    .map((observation) => ({ finding: `M${observation.slice(1)}`, observation }));
  const taken = planned.filter(({ finding }) => chainFindings.includes(finding));
  if (taken.length > 0) {
    const pairs = taken.map(({ finding, observation }) => `${observation} (${finding})`).join(', ');
    throw new CommandError(
      'invalid-records',
      `observations whose number already names a finding of the chain: ${pairs}`,
    );
  }
  return planned;
}

/**
 * Reads the chain whose head is `runDir`, following each run's predecessor back to a first review. A run without
 * records is `missing-records`, a predecessor whose run ID differs from the one recorded is `predecessor-mismatch`,
 * and an unsealed predecessor is `unsealed-predecessor`.
 */
export function readChain(runDir: string): ChainRun[] {
  const chain: ChainRun[] = [];
  const visited = new Set<string>();
  let current: { runDir: string; runId: string | undefined } | undefined = { runDir, runId: undefined };
  while (current !== undefined) {
    if (visited.has(current.runDir)) {
      throw new CommandError('invalid-records', `${current.runDir} appears twice in its own chain`);
    }
    visited.add(current.runDir);
    const records = readRunRecords(current.runDir);
    const index = indexRun(records, path.join(current.runDir, RECORDS_FILE));
    if (current.runId !== undefined && index.manifest.runId !== current.runId) {
      throw new CommandError(
        'predecessor-mismatch',
        `${current.runDir} holds run ${index.manifest.runId}, not the predecessor ${current.runId} that its successor names`,
      );
    }
    if (chain.length > 0 && index.seal === undefined) {
      throw new CommandError('unsealed-predecessor', `the predecessor ${current.runDir} is not sealed`);
    }
    chain.unshift({ runDir: current.runDir, records, index });
    const predecessor = index.manifest.predecessor;
    current = predecessor === null ? undefined : { runDir: predecessor.path, runId: predecessor.runId };
  }
  return chain;
}

/** Reads the chain whose head is `runDir` and returns each finding's state. */
export function readChainStatus(runDir: string): ChainStatus {
  const chain = readChain(runDir);
  const head = chain.at(-1);
  if (head === undefined) throw new CommandError('missing-records', `${runDir} does not contain ${RECORDS_FILE}`);
  return { runId: head.index.manifest.runId, sealed: head.index.seal !== undefined, findings: foldChain(chain) };
}

// region | Helpers

interface FindingState {
  finding: string;
  /** The finding's outcome in each run since it was minted, starting with `open` in the minting run. */
  outcomes: FollowUpOutcome[];
  severity: ScoredSeverity | null;
  duplicateOf: string | null;
  originRun: string;
  originCommit: string;
  observation: { runId: string; observation: string } | null;
  draft: boolean;
  /** The `accepted` record in force, with the run that holds it and whether that run is an unsealed head. */
  acceptance: { record: StoredRecordOf<'acceptance'>; runId: string; draft: boolean } | null;
  text: FindingText | null;
}

/** Applies a run's follow-up to a finding's state. A follow-up that resolves the finding ends its acceptance. */
function applyFollowUp(
  state: FindingState,
  followUp: StoredRecordOf<'follow-up'>,
  index: RunIndex,
  runId: string,
): void {
  state.outcomes.push(followUp.outcome);
  if (followUp.observation !== null) state.observation = { runId, observation: followUp.observation };
  state.duplicateOf = followUp.duplicateOf;
  if (followUp.outcome === 'open') {
    state.severity = followUp.observation === null ? null : findConfirmedSeverity(index, followUp.observation);
  } else if (followUp.outcome !== 'not-retested') {
    state.severity = null;
    state.acceptance = null;
  }
}

/** Orders IDs that share a letter prefix by their number. */
function compareFindingIds(left: string, right: string): number {
  return parseFindingNumber(left) - parseFindingNumber(right) || left.localeCompare(right);
}

/** Returns a finding's acceptance in force, held or stale against the finding's current severity, or null. */
function describeAcceptance({ acceptance, severity }: FindingState): FindingAcceptance | null {
  const accepted = acceptance?.record.severity ?? null;
  if (acceptance === null || accepted === null) return null;
  const { record, runId, draft } = acceptance;
  return {
    state: accepted === severity?.severity ? 'held' : 'stale',
    severity: accepted,
    decidedBy: record.decidedBy,
    decidedOn: record.decidedOn,
    runId,
    record: record.id,
    draft,
  };
}

/** Returns the severity at which the run's ruling in force confirms an observation, or null. */
function findConfirmedSeverity(index: RunIndex, observation: string): ScoredSeverity | null {
  const ruling = index.rulings.get(observation)?.ruling;
  if (ruling?.decision !== 'confirmed') return null;
  const { likelihood, impact, condition } = ruling;
  return { likelihood, impact, severity: severityOf(likelihood, impact), condition };
}

/** Returns the text in force on an observation whose ruling in force confirms it, or undefined. */
function findText(index: RunIndex, observation: string | null, runId: string, draft: boolean): FindingText | undefined {
  if (observation === null || findConfirmedSeverity(index, observation) === null) return undefined;
  const record = index.texts.get(observation);
  if (record === undefined) return undefined;
  const { title, description, attackPath, fix, locations, weakness } = record;
  return {
    title,
    description,
    attackPath,
    fix,
    ...(locations !== undefined && { locations }),
    ...(weakness !== undefined && { weakness }),
    runId,
    record: record.id,
    draft,
  };
}

/** Returns whether a finding is open after its latest outcome other than `not-retested` before it was `fixed`. */
function isRegressed(outcomes: readonly FollowUpOutcome[]): boolean {
  if (outcomes.at(-1) !== 'open') return false;
  const earlier = outcomes.slice(0, -1).findLast((outcome) => outcome !== 'not-retested');
  return earlier === 'fixed';
}

// endregion | Helpers

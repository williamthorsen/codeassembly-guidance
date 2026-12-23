/**
 * A retest's findings: each finding of the chain, with its status at the head and its evidence, split into those that
 * count as current risk and those that a run resolved.
 */
import { type ChainRun, type FindingAcceptance, type FindingStatus, foldChain } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { findOriginEvidence } from './follow-up-rows.ts';
import type { Position, Weakness } from './input-schemas.ts';
import type { LensFile } from './lens-file.ts';
import { withFindingLocations } from './locations.ts';
import type { ObservationEvidence } from './observation-evidence.ts';
import type { ScoredSeverity } from './queue-schemas.ts';
import type { StoredRecordOf } from './records-schemas.ts';
import type { ReportFinding, ReportText } from './report-finding.ts';

/** Where a finding was first reported: the commit of the run that minted it, and its locations at that commit. */
export interface FindingOrigin {
  commit: string;
  file: string;
  startLine: number;
  endLine: number | null;
  /** Every location at that commit, the primary location first. */
  locations: Position[];
}

/** What a retest states about a finding that counts as current risk, beside its evidence. */
export interface FindingFollowUp {
  status: 'not-retested' | 'open';
  regressed: boolean;
  /**
   * The last severity that the finding had in an earlier run, so that a regression states its severity before the
   * fix; null for a finding that this run mints.
   */
  earlierSeverity: ScoredSeverity | null;
  /** The reviewer's reason for the status; null for a finding that this run mints. */
  reason: string | null;
  origin: FindingOrigin;
  /** Whether a lens reported the flaw in this run: false for a carried observation and for a finding not retested. */
  observedByLens: boolean;
  /** The client's acceptance of the finding's risk, held or stale; null without one in force. */
  acceptance: FindingAcceptance | null;
}

/** A finding of the chain that is fixed, a false positive, or a duplicate, which does not count as current risk. */
export interface ResolvedFinding {
  id: string;
  label: string;
  entry: string;
  /** The entry's name, or an empty string when this run read no lens with the finding's label. */
  entryName: string;
  flaw: string;
  status: 'duplicate-of' | 'false-positive' | 'fixed';
  duplicateOf: string | null;
  /** The last severity that the finding had in an earlier run; null for a finding that never had one. */
  earlierSeverity: ScoredSeverity | null;
  reason: string;
  reviewer: string;
  origin: FindingOrigin;
  /** Whether this run set the status, rather than an earlier run of the chain. */
  setByThisRun: boolean;
  /** The client-facing text that the reviewer approved, or null. */
  text: ReportText | null;
}

/** A finding built from a finding row of this run's queue, and whether a lens reported its flaw. */
export interface RowFinding {
  finding: ReportFinding;
  observedByLens: boolean;
}

/** Everything from which `buildRetestFindings` derives a retest's findings. */
export interface RetestInputs {
  /** The chain, ordered from its first review to this run, which is sealed. */
  chain: readonly ChainRun[];
  /** Each lens file that this run read, by path. */
  lenses: ReadonlyMap<string, LensFile>;
  /** The IDs of the open questions that list each finding. */
  questionsOf: ReadonlyMap<string, string[]>;
  /** Builds a finding, under `id`, from the finding row `row` of this run's queue; undefined for an unknown row. */
  buildRowFinding: (row: string, id: string, severity: ScoredSeverity) => RowFinding | undefined;
}

/** A retest's findings, and the finding that each cited finding row of the queue reports. */
export interface RetestFindings {
  /** The open and not-retested findings, in finding order. */
  findings: ReportFinding[];
  /** The fixed, false-positive, and duplicate findings, in finding order. */
  resolved: ResolvedFinding[];
  /** The earlier finding that each finding row reports, by row ID, for each row that a follow-up of this run cites. */
  findingOfRow: Map<string, string>;
}

/** Returns a report finding with the client-facing locations and the weakness that its text states, if any. */
export function applyFindingText(finding: ReportFinding, text: StoredRecordOf<'finding-text'> | null): ReportFinding {
  const { file, startLine, endLine, locations } = finding;
  const located = withFindingLocations({ file, startLine, endLine, locations }, text);
  return {
    ...finding,
    file: located.file,
    startLine: located.startLine,
    endLine: located.endLine,
    locations: located.locations,
    references: applyWeakness(finding.references, text),
  };
}

/**
 * Builds a retest's findings from the chain's status at its head. An open finding takes its evidence from the finding
 * row of the observation that its status cites, a finding not retested from the evidence that its origin run's seal
 * copied, and a resolved finding the reason of the follow-up that resolved it. A status that the records do not
 * support, such as an open finding without an observation of this run, is `invalid-records`.
 */
export function buildRetestFindings(inputs: RetestInputs): RetestFindings {
  const { chain } = inputs;
  const head = chain.at(-1);
  if (head === undefined) throw new Error('the chain is empty');
  const findings: ReportFinding[] = [];
  const resolved: ResolvedFinding[] = [];
  const lastSeverityOf = indexLastSeverities(chain.slice(0, -1));
  for (const folded of foldChain(chain)) {
    const status = { ...folded, earlierSeverity: lastSeverityOf.get(folded.finding) ?? null };
    const { evidence, text: originText } = findOriginEvidence(status, chain);
    const origin = {
      commit: status.originCommit,
      file: evidence.file,
      startLine: evidence.startLine,
      endLine: evidence.endLine,
      locations: evidence.locations.map(({ file, startLine, endLine }) => ({ file, startLine, endLine })),
    };
    const latest = findLatestFollowUp(chain, status.finding);
    if (status.status === 'open') {
      const finding = buildOpenFinding(status, origin, latest, head, inputs);
      findings.push({ ...finding, addedBy: evidence.addedBy ?? finding.addedBy });
    } else if (status.status === 'not-retested') {
      findings.push(buildUnretestedFinding(status, evidence, originText, origin, latest, inputs));
    } else {
      if (latest === undefined) throw new CommandError('invalid-records', `${status.finding} has no follow-up`);
      resolved.push({
        id: status.finding,
        ...resolveEntry(evidence, inputs.lenses),
        entry: evidence.entry,
        flaw: evidence.flaw,
        status: status.status,
        duplicateOf: status.duplicateOf,
        earlierSeverity: status.earlierSeverity,
        reason: latest.followUp.reason,
        reviewer: latest.followUp.by.name,
        origin,
        setByThisRun: latest.run === head,
        text: toReportText(status.text),
      });
    }
  }
  const findingOfRow = new Map<string, string>();
  for (const { finding, observation } of head.index.followUps.values()) {
    if (observation !== null) findingOfRow.set(toRowId(observation), finding);
  }
  return { findings, resolved, findingOfRow };
}

/** Returns the client-facing fields of a finding's text in force, or null. */
export function toReportText(
  text: (Omit<ReportText, 'weakness'> & { weakness?: ReportText['weakness'] | undefined }) | null,
): ReportText | null {
  if (text === null) return null;
  const { title, description, attackPath, fix, weakness } = text;
  return { title, description, attackPath, fix, ...(weakness !== undefined && { weakness }) };
}

// region | Helpers

const CWE_REFERENCE = /^CWE-\d+$/;

/** Returns a finding's references with the weakness of its text, when it has one, in place of the CWEs among them. */
function applyWeakness(references: readonly string[], text: { weakness?: Weakness | undefined } | null): string[] {
  const weakness = text?.weakness;
  if (weakness === undefined) return [...references];
  return [...references.filter((reference) => !CWE_REFERENCE.test(reference)), `${weakness.cwe}: ${weakness.name}`];
}

/** A finding's follow-up in force, with the run that recorded it. */
interface LatestFollowUp {
  followUp: StoredRecordOf<'follow-up'>;
  run: ChainRun;
}

/**
 * Builds an open finding from the finding row of the observation of this run that its status cites, with the locations
 * and weakness of the text that this run recorded on that observation.
 */
function buildOpenFinding(
  status: FindingStatus,
  origin: FindingOrigin,
  latest: LatestFollowUp | undefined,
  head: ChainRun,
  inputs: RetestInputs,
): ReportFinding {
  const { finding, severity, observation } = status;
  if (severity === null || observation?.runId !== head.index.manifest.runId) {
    throw new CommandError('invalid-records', `${finding} is open without a confirmed observation of this run`);
  }
  const row = toRowId(observation.observation);
  const built = inputs.buildRowFinding(row, finding, severity);
  if (built === undefined) {
    throw new CommandError('invalid-records', `the queue has no disposed finding row ${row}, which reports ${finding}`);
  }
  const text = head.index.texts.get(observation.observation) ?? null;
  return {
    ...applyFindingText(built.finding, text),
    text: toReportText(status.text),
    followUp: {
      status: 'open',
      regressed: status.regressed,
      earlierSeverity: status.earlierSeverity,
      reason: latest?.run === head ? latest.followUp.reason : null,
      origin,
      observedByLens: built.observedByLens,
      acceptance: status.acceptance,
    },
  };
}

/**
 * Builds a finding that this run did not retest from its origin evidence, with the weakness of its origin run's text,
 * at its last known severity.
 */
function buildUnretestedFinding(
  status: FindingStatus,
  evidence: ObservationEvidence,
  originText: StoredRecordOf<'finding-text'> | null,
  origin: FindingOrigin,
  latest: LatestFollowUp | undefined,
  inputs: RetestInputs,
): ReportFinding {
  const { finding, severity } = status;
  if (severity === null || latest === undefined) {
    throw new CommandError('invalid-records', `${finding} is not retested without a severity or a follow-up`);
  }
  return {
    id: finding,
    ...resolveEntry(evidence, inputs.lenses),
    entry: evidence.entry,
    severity: severity.severity,
    likelihood: severity.likelihood,
    impact: severity.impact,
    condition: severity.condition,
    file: origin.file,
    startLine: origin.startLine,
    endLine: origin.endLine,
    locations: origin.locations.map((position) => ({ ...position, sources: [] })),
    flaw: evidence.flaw,
    disposition: 'confirmed',
    sources: [{ reference: finding, attackPath: evidence.attackPath, fix: evidence.fix }],
    closedTraces: [],
    references: applyWeakness(evidence.references, originText),
    questions: inputs.questionsOf.get(finding) ?? [],
    text: toReportText(status.text),
    addedBy: evidence.addedBy ?? null,
    followUp: {
      status: 'not-retested',
      regressed: false,
      earlierSeverity: status.earlierSeverity,
      reason: latest.followUp.reason,
      origin,
      observedByLens: false,
      acceptance: status.acceptance,
    },
  };
}

/** Returns the follow-up of a finding in the latest run of the chain that recorded one. */
function findLatestFollowUp(chain: readonly ChainRun[], finding: string): LatestFollowUp | undefined {
  for (const run of chain.toReversed()) {
    const followUp = run.index.followUps.get(finding);
    if (followUp !== undefined) return { followUp, run };
  }
  return undefined;
}

/**
 * Maps each finding of the runs before the head to the last severity that it had at the end of one of them. The
 * chain's own `earlierSeverity` is the severity at the end of the previous run, which is null for a finding that the
 * run found fixed.
 */
function indexLastSeverities(earlier: readonly ChainRun[]): Map<string, ScoredSeverity> {
  const lastSeverityOf = new Map<string, ScoredSeverity>();
  for (const position of earlier.keys()) {
    const statuses = foldChain(earlier.slice(0, position + 1));
    for (const { finding, severity } of statuses) {
      if (severity !== null) lastSeverityOf.set(finding, severity);
    }
  }
  return lastSeverityOf;
}

/**
 * Splits an evidence's label, `{lens label} {entry}`, into the lens's label and the entry's name. The evidence does not
 * record the lens file, so the name comes from a lens that this run read; without one, the name is empty.
 */
function resolveEntry(
  evidence: ObservationEvidence,
  lenses: ReadonlyMap<string, LensFile>,
): { label: string; entryName: string } {
  const suffix = ` ${evidence.entry}`;
  const label = evidence.label.endsWith(suffix) ? evidence.label.slice(0, -suffix.length) : evidence.label;
  const lens = lenses.values().find((candidate) => candidate.label === label);
  return { label, entryName: lens?.entries.get(evidence.entry)?.name ?? '' };
}

/** Returns the queue row of an observation: `M{nn}` for `O{nn}`. */
function toRowId(observation: string): string {
  return `M${observation.slice(1)}`;
}

// endregion | Helpers

/**
 * The retest's match input: the merged items and the chain's earlier findings from which the run's agent links one
 * to the other, as `match-input` writes them.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { type ChainRun, type FindingStatus, foldChain, readChain } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import type { Position } from './input-schemas.ts';
import { listLocations, type LocatedHolder, withFindingLocations } from './locations.ts';
import { MergedFileSchema, type MergeRecord } from './merge-schemas.ts';
import type { ScoredSeverity } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { readObservationEvidence } from './records-file.ts';
import type { FollowUpOutcome } from './records-schemas.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import type { RunRecord } from './run-record-schemas.ts';

/** The file, inside the run directory, into which `match-input` writes the match agent's input. */
export const MATCH_INPUT_FILE = 'match-input.json';

/** One merged item as the match agent sees it: its flaw, its locations, and its observation's attack path and fix. */
export interface MatchInputItem {
  id: string;
  label: string;
  file: string;
  startLine: number;
  endLine: number | null;
  /** Every location of the flaw, the primary location first. */
  locations: Position[];
  flaw: string;
  attackPath: string;
  fix: string;
}

/** One finding of the chain before the run, with its status and the evidence of its latest observation. */
export interface MatchInputFinding {
  finding: string;
  status: FollowUpOutcome;
  severity: ScoredSeverity | null;
  duplicateOf: string | null;
  /** Whether a file of the evidence's locations is among the files of the run's export. */
  inExport: boolean;
  evidence: {
    runId: string;
    commit: string;
    observation: string;
    label: string;
    entry: string;
    file: string;
    startLine: number;
    endLine: number | null;
    /** Every location of the flaw at the evidence's commit, the primary location first. */
    locations: Position[];
    flaw: string;
    attackPath: string;
    fix: string;
  };
}

/** The file that `match-input` writes. */
export interface MatchInput {
  commit: string;
  items: MatchInputItem[];
  findings: MatchInputFinding[];
}

/**
 * Writes the match agent's input: the run's merged items and every finding of the chain before the run, each with its
 * latest evidence. It is refused before `merge`, so that the lenses, which run before it, never read the earlier
 * findings; in a run that follows no predecessor; and once the run has matched.
 */
export function runMatchInput(runDir: string): { ok: true } & Record<string, unknown> {
  const record = readRunRecord(runDir);
  const { chain } = requireRetest(runDir, record);
  if (record.match !== undefined) throw new CommandError('invalid-args', 'the run record already has a match');
  const input = buildMatchInput(runDir, record, chain);
  writeFileSync(path.join(runDir, MATCH_INPUT_FILE), `${JSON.stringify(input, null, 2)}\n`, 'utf8');
  updateRunRecord(runDir, (current) => ({ ...current, matchInput: { output: MATCH_INPUT_FILE } }));
  return { ok: true, output: MATCH_INPUT_FILE, ...input };
}

/** Builds the match agent's input from the run's merged items and the chain before the run. */
export function buildMatchInput(runDir: string, record: RunRecord, chain: readonly ChainRun[]): MatchInput {
  const exported = requireExport(record);
  const head = chain.at(-1);
  if (head === undefined || record.merge === undefined) throw new Error('requireRetest returned no head or merge');
  const merged = readInput(path.join(runDir, record.merge.output), MergedFileSchema);
  const items = merged.items.map((item): MatchInputItem => {
    const observation = head.index.observations.get(`O${item.id.slice(1)}`);
    if (observation === undefined) {
      throw new CommandError('invalid-records', `the run does not contain the observation of ${item.id}`);
    }
    const { id, label, file, startLine, endLine, flaw } = item;
    const { attackPath, fix } = observation;
    return { id, label, file, startLine, endLine, locations: toPositions(item), flaw, attackPath, fix };
  });
  const files = new Set(exported.files);
  const earlier = chain.slice(0, -1);
  const findings = foldChain(earlier).map((finding) => toInputFinding(finding, earlier, files));
  return { commit: exported.commit, items, findings };
}

/**
 * Returns the chain of a retest that has merged: `missing-merge` before the merge, and `invalid-args` in a run whose
 * manifest names no predecessor.
 */
export function requireRetest(runDir: string, record: RunRecord): { chain: ChainRun[]; merge: MergeRecord } {
  if (record.merge === undefined) {
    throw new CommandError('missing-merge', 'the run record has no merge; run `merge` first');
  }
  const chain = readChain(runDir);
  if (chain.length < 2) {
    throw new CommandError('invalid-args', 'the run follows no predecessor, so it has no earlier findings to match');
  }
  return { chain, merge: record.merge };
}

// region | Helpers

/**
 * Returns a finding with the evidence of the observation that its status cites, read from the run that holds it with
 * the locations of the observations consolidated into it. A finding without such an observation is `invalid-records`.
 */
function toInputFinding(
  finding: FindingStatus,
  chain: readonly ChainRun[],
  exportedFiles: ReadonlySet<string>,
): MatchInputFinding {
  const cited = finding.observation;
  const run = chain.find(({ index }) => index.manifest.runId === cited?.runId);
  const observation =
    cited === null || run === undefined ? undefined : readObservationEvidence(run.index, cited.observation);
  if (cited === null || run === undefined || observation === undefined) {
    throw new CommandError('invalid-records', `the chain does not contain the evidence of ${finding.finding}`);
  }
  const located = withFindingLocations(observation, run.index.texts.get(cited.observation) ?? null);
  const { label, entry, file, startLine, endLine, flaw, attackPath, fix } = located;
  return {
    finding: finding.finding,
    status: finding.status,
    severity: finding.severity,
    duplicateOf: finding.duplicateOf,
    inExport: toPositions(located).some((position) => exportedFiles.has(position.file)),
    evidence: {
      runId: run.index.manifest.runId,
      commit: run.index.manifest.commit,
      observation: observation.observation,
      label,
      entry,
      file,
      startLine,
      endLine,
      locations: toPositions(located),
      flaw,
      attackPath,
      fix,
    },
  };
}

/** Returns every location of a flaw as positions, without the lens findings that report each. */
function toPositions(holder: LocatedHolder): Position[] {
  return listLocations(holder).map(({ file, startLine, endLine }) => ({ file, startLine, endLine }));
}

// endregion | Helpers

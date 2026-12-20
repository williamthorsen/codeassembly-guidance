/**
 * The retest's match step: the input from which the run's agent links the merged items to the chain's findings, and
 * the command that records the links, the carried observations, and the findings outside the export.
 */
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  type ChainRun,
  type FindingStatus,
  foldChain,
  parseFindingNumber,
  readChain,
  UNRESOLVED_STATUSES,
} from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { type Position, severityOf } from './input-schemas.ts';
import { readLensEntries } from './lens-entries.ts';
import { listLocations, type LocatedHolder, withFindingLocations } from './locations.ts';
import {
  type MatchFile,
  MatchFileSchema,
  type MergedFile,
  MergedFileSchema,
  type MergedItem,
  type MergeRecord,
} from './merge-schemas.ts';
import type { EarlierMatch } from './queue.ts';
import type { ScoredSeverity } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { type AppendableRecordInput, appendRecords, HELPER } from './records.ts';
import { readObservationEvidence } from './records-file.ts';
import type { FollowUpOutcome } from './records-schemas.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import type { RunRecord } from './run-record-schemas.ts';
import { RECORDS_BRIEF_VERSION } from './schemas.ts';

/** The file, inside the run directory, that holds the match file that `match` recorded. */
export const MATCH_FILE = 'match.json';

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
 * Returns, by item ID, each earlier finding that the run's `match` linked to an item or carried into one, with the
 * finding's status before the run. A run that follows no predecessor, or that has no records, has none.
 */
export function readEarlierMatches(runDir: string, record: RunRecord, merged: MergedFile): Map<string, EarlierMatch[]> {
  const matches = new Map<string, EarlierMatch[]>();
  if (record.briefVersion < RECORDS_BRIEF_VERSION) return matches;
  const chain = readChain(runDir);
  const head = chain.at(-1);
  if (head === undefined || chain.length < 2) return matches;
  const statusOf = new Map(foldChain(chain.slice(0, -1)).map(({ finding, status }) => [finding, status]));
  function add(item: string, finding: string, kind: EarlierMatch['kind']): void {
    const status = statusOf.get(finding);
    if (status === undefined)
      throw new CommandError('invalid-records', `the chain does not contain finding ${finding}`);
    matches.set(item, [...(matches.get(item) ?? []), { finding, kind, status }]);
  }
  for (const { kind, finding, observation } of head.index.matches) {
    if (kind === 'link' && observation !== null) add(`M${observation.slice(1)}`, finding, 'link');
  }
  for (const item of merged.items) {
    if (item.carried !== undefined) add(item.id, item.carried.finding, 'carried');
  }
  return matches;
}

/**
 * Validates the match agent's file against the chain, adds each carried observation to `merged.json` as an item
 * numbered after the merged items, and appends the carried observations and the advisory `match` records of the links
 * and of the findings outside the export. Every refusal of the file is `invalid-input`, and nothing is written until
 * every check passes. It is refused before `merge`, in a run that follows no predecessor, once the run has matched,
 * and once `refuter-input` has run.
 */
export function runMatch(
  runDir: string,
  options: { file: string; brief: string; now: Date },
): { ok: true } & Record<string, unknown> {
  const record = readRunRecord(runDir);
  const { chain, merge } = requireRetest(runDir, record);
  if (record.match !== undefined) throw new CommandError('invalid-args', 'the run record already has a match');
  if (record.refuterInput !== undefined) {
    throw new CommandError('invalid-args', 'the run record already has a refuter input, which read the merged items');
  }
  const match = readInput(options.file, MatchFileSchema);
  const input = buildMatchInput(runDir, record, chain);
  checkMatch(match, input, new Set(requireExport(record).files));
  const lastNumber = Math.max(
    ...input.items.map(({ id }) => parseFindingNumber(id)),
    ...input.findings.map(({ finding }) => parseFindingNumber(finding)),
  );
  const briefDir = path.dirname(options.brief);
  const carried = match.carried.map((entry, position) =>
    buildCarriedItem(entry, `M${String(lastNumber + position + 1).padStart(2, '0')}`, briefDir),
  );
  const records: AppendableRecordInput[] = [
    ...carried.map(({ observation }) => observation),
    ...match.links.map(({ item, finding, reason }): AppendableRecordInput => ({
      type: 'match',
      by: HELPER,
      kind: 'link',
      finding,
      observation: `O${item.slice(1)}`,
      reason,
    })),
    ...match.outside.map(({ finding, reason }): AppendableRecordInput => ({
      type: 'match',
      by: HELPER,
      kind: 'outside-export',
      finding,
      observation: null,
      reason,
    })),
  ];
  appendRecords(runDir, records, options.now);
  const mergedPath = path.join(runDir, merge.output);
  const merged = readInput(mergedPath, MergedFileSchema);
  const items = [...merged.items, ...carried.map(({ item }) => item)];
  writeFileSync(mergedPath, `${JSON.stringify({ ...merged, items }, null, 2)}\n`, 'utf8');
  const matchFile = path.join(runDir, MATCH_FILE);
  if (path.resolve(options.file) !== path.resolve(matchFile)) copyFileSync(options.file, matchFile);
  const counts = { links: match.links.length, carried: carried.length, outside: match.outside.length };
  updateRunRecord(runDir, (current) => ({ ...current, match: { output: MATCH_FILE, counts } }));
  return {
    ok: true,
    output: MATCH_FILE,
    counts,
    carried: carried.map(({ item }) => ({ finding: item.carried?.finding, id: item.id })),
  };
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

// region | Helpers

type CarriedEntry = MatchFile['carried'][number];

/**
 * Builds the merged item and the observation of one carried finding, taking the lens entry's references from the lens
 * file. An entry that the lens file lacks is `invalid-input`.
 */
function buildCarriedItem(
  entry: CarriedEntry,
  id: string,
  briefDir: string,
): { item: MergedItem; observation: AppendableRecordInput } {
  const lens = readLensEntries(path.resolve(briefDir, entry.lens));
  const lensEntry = lens.entries.get(entry.entry);
  if (lensEntry === undefined) {
    throw new CommandError(
      'invalid-input',
      `the lens ${entry.lens} has no entry ${entry.entry}; carry ${entry.finding} under the lens's current entry for its flaw`,
    );
  }
  const { finding, label, file, startLine, endLine, flaw, attackPath, fix, likelihood, impact, condition } = entry;
  const locations = (entry.locations ?? [{ file, startLine, endLine }]).map((position) => ({
    ...position,
    sources: [],
  }));
  const item: MergedItem = {
    id,
    label,
    labels: [label],
    sources: [],
    severities: [{ likelihood, impact, severity: severityOf(likelihood, impact), condition, sources: [] }],
    file,
    startLine,
    endLine,
    locations,
    flaw,
    confidence: 'high',
    seenInPassing: false,
    carried: { finding, lens: entry.lens, entry: entry.entry, attackPath, fix },
  };
  const observation: AppendableRecordInput = {
    type: 'observation',
    by: HELPER,
    observation: `O${id.slice(1)}`,
    label,
    entry: entry.entry,
    file,
    startLine,
    endLine,
    locations,
    flaw,
    attackPath,
    fix,
    references: [...lens.sources, ...lensEntry.cwes],
    sources: [],
    carriedFrom: finding,
  };
  return { item, observation };
}

/** Builds the match agent's input from the run's merged items and the chain before the run. */
function buildMatchInput(runDir: string, record: RunRecord, chain: readonly ChainRun[]): MatchInput {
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
 * Refuses a match file that names an unknown item or finding, covers one finding twice, links a duplicate, carries or
 * lists as outside a resolved finding, carries a flaw at a location outside the export, lists as outside a finding
 * with a location in the export, or leaves an unresolved finding uncovered: linked or carried when one of its
 * locations is in the export, and linked, carried, or outside otherwise.
 */
function checkMatch(match: MatchFile, input: MatchInput, exportedFiles: ReadonlySet<string>): void {
  const items = new Set(input.items.map(({ id }) => id));
  const findings = new Map(input.findings.map((finding) => [finding.finding, finding]));
  const covered = new Map<string, string>();
  const entries = [
    ...match.links.map(({ finding, item }) => ({ finding, kind: 'link', item })),
    ...match.carried.map(({ finding }) => ({ finding, kind: 'carried', item: undefined })),
    ...match.outside.map(({ finding }) => ({ finding, kind: 'outside', item: undefined })),
  ];
  for (const { finding: id, kind, item } of entries) {
    const finding = findings.get(id);
    if (finding === undefined) refuse(`the chain does not contain finding ${id}`);
    if (item !== undefined && !items.has(item)) refuse(`the run's merged items do not contain ${item}`);
    const earlier = covered.get(id);
    if (earlier !== undefined) refuse(`${id} appears twice: as ${earlier} and as ${kind}`);
    covered.set(id, kind);
    if (finding.status === 'duplicate-of')
      refuse(`${id} is a duplicate of ${finding.duplicateOf ?? 'another finding'}`);
    const resolved = !UNRESOLVED_STATUSES.has(finding.status);
    if (kind !== 'link' && resolved) refuse(`${id} is ${finding.status}; only an unresolved finding is ${kind}`);
    if (kind === 'outside' && finding.inExport) refuse(`${id} is in the export, so it is linked or carried`);
  }
  for (const carried of match.carried) {
    const positions = carried.locations ?? [carried];
    for (const { file } of positions) {
      if (!exportedFiles.has(file)) refuse(`${carried.finding} is carried at ${file}, which is not in the export`);
    }
  }
  const uncovered = input.findings
    .filter(({ finding, status }) => UNRESOLVED_STATUSES.has(status) && !covered.has(finding))
    .map(({ finding }) => finding);
  if (uncovered.length > 0) {
    throw new CommandError(
      'invalid-input',
      `unresolved findings neither linked, carried, nor outside: ${uncovered.join(', ')}`,
      {
        findings: uncovered,
      },
    );
  }
}

/** Throws `invalid-input` with `message`. */
function refuse(message: string): never {
  throw new CommandError('invalid-input', message);
}

/**
 * Returns the chain of a retest that has merged: `missing-merge` before the merge, and `invalid-args` in a run whose
 * manifest names no predecessor.
 */
function requireRetest(runDir: string, record: RunRecord): { chain: ChainRun[]; merge: MergeRecord } {
  if (record.merge === undefined) {
    throw new CommandError('missing-merge', 'the run record has no merge; run `merge` first');
  }
  const chain = readChain(runDir);
  if (chain.length < 2) {
    throw new CommandError('invalid-args', 'the run follows no predecessor, so it has no earlier findings to match');
  }
  return { chain, merge: record.merge };
}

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

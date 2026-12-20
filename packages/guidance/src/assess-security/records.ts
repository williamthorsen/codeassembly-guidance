/**
 * Appends a run's records to `records.jsonl` and seals the run. Every rule on the sequence of records is checked
 * before a line is appended, so that a run directory never contains an invalid sequence.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import {
  type ChainRun,
  type FindingStatus,
  foldChain,
  parseFindingNumber,
  planMint,
  readChain,
  UNRESOLVED_STATUSES,
} from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { indexRun, readObservationEvidence, readRunRecords, RECORDS_FILE, type RunIndex } from './records-file.ts';
import type { MatchRecordInput, RecordInput, StoredRecord, StoredRecordOf } from './records-schemas.ts';

/** The file that a run holds while it appends, so that two appends never assign one record ID. */
export const RECORDS_LOCK_FILE = 'records.lock';

/** The file in a predecessor's directory that names the one run that follows it. */
export const SUCCESSOR_FILE = 'successor.json';

/**
 * The author of every record that the helper writes itself: the run manifest, the observations, the matches, and the
 * seal.
 */
export const HELPER = { kind: 'agent', name: 'assess-security' } as const;

/** A record that an append after the manifest takes: one that `record` appends, or a match that `match` appends. */
export type AppendableRecordInput = Exclude<RecordInput, { type: 'run' }> | MatchRecordInput;

/**
 * Validates `input` against the run's records and its chain, and appends it with its ID and time. A run record's
 * predecessor path is resolved and claimed before the append.
 */
export function appendRecord(runDir: string, input: RecordInput, now: Date): StoredRecord {
  if (input.type !== 'run') {
    const [record] = appendRecords(runDir, [input], now);
    if (record === undefined) throw new Error('appendRecords returned no record for one input');
    return record;
  }
  mkdirSync(runDir, { recursive: true });
  return withRunLock(runDir, () => {
    const records = existsSync(path.join(runDir, RECORDS_FILE)) ? readRunRecords(runDir) : [];
    if (records.length > 0) throw new CommandError('invalid-input', 'the run already has its run record');
    return appendRunRecord(runDir, input, { id: `r-${records.length + 1}`, at: now.toISOString() });
  });
}

/**
 * Validates each input against the run's records, its chain, and the inputs before it, and appends them all in one
 * write, or none when any is refused.
 */
export function appendRecords(runDir: string, inputs: readonly AppendableRecordInput[], now: Date): StoredRecord[] {
  mkdirSync(runDir, { recursive: true });
  return withRunLock(runDir, () => {
    const file = path.join(runDir, RECORDS_FILE);
    if (!existsSync(file) || readRunRecords(runDir).length === 0) {
      throw new CommandError('invalid-input', 'the first record of a run is its run record');
    }
    const chain = readChain(runDir);
    let head = requireHead(chain);
    if (head.index.seal !== undefined) throw new CommandError('sealed-run', `${runDir} is sealed`);
    const earlier = foldChain(chain.slice(0, -1));
    const at = now.toISOString();
    const appended: StoredRecord[] = [];
    for (const input of inputs) {
      checkRecord(input, head, earlier);
      const record: StoredRecord = { id: `r-${head.records.length + 1}`, at, ...input };
      const records = [...head.records, record];
      head = { ...head, records, index: indexRun(records, file) };
      appended.push(record);
    }
    const lines = appended.map((record) => `${JSON.stringify(record)}\n`).join('');
    if (lines !== '') appendFileSync(file, lines, 'utf8');
    return appended;
  });
}

/**
 * Refuses a predecessor that a run in `runDir` cannot follow, without claiming it: the run itself, a directory without
 * records, an unsealed run, or one that another existing run already follows. Returns its path and run ID.
 */
export function checkPredecessor(runDir: string, predecessorDir: string): { path: string; runId: string } {
  if (path.resolve(predecessorDir) === path.resolve(runDir)) {
    throw new CommandError('invalid-input', 'a run cannot follow itself');
  }
  const predecessorHead = requireHead(readChain(predecessorDir));
  if (predecessorHead.index.seal === undefined) {
    throw new CommandError('unsealed-predecessor', `the predecessor ${predecessorDir} is not sealed`);
  }
  const claimFile = path.join(predecessorDir, SUCCESSOR_FILE);
  const claimant = existsSync(claimFile) ? readClaimantPath(claimFile) : undefined;
  if (claimant !== undefined && existsSync(claimant) && path.resolve(claimant) !== path.resolve(runDir)) {
    throw new CommandError('forked-chain', `${claimant} already follows ${predecessorDir}`, { successor: claimant });
  }
  return { path: predecessorDir, runId: predecessorHead.index.manifest.runId };
}

/** What a chain's head run lacks before its seal. */
export interface SealGaps {
  /** The observations without a ruling in force. */
  unruled: string[];
  /** The findings whose follow-up's linked observation lacks the ruling that the outcome needs. */
  contradicting: string[];
  /** The unresolved findings of the chain before the head without a follow-up in force. */
  missing: string[];
  /**
   * The confirmed observations that the seal would mint, or that an `open` follow-up cites, without a finding text in
   * force; empty unless the run needs finding texts.
   */
  untexted: string[];
}

/** Whether the run needs the reviewer's client-facing text for each finding that it reports. */
export interface SealOptions {
  requireTexts: boolean;
}

/** Lists what the head run of `chain` lacks before `sealRun` accepts it, as `sealRun` checks it. */
export function listSealGaps(chain: readonly ChainRun[], options: SealOptions): SealGaps {
  const { index } = requireHead(chain);
  const unruled = index.observations
    .keys()
    .filter((observation) => !index.rulings.has(observation))
    .toArray();
  const contradicting = index.followUps
    .values()
    .filter((followUp) => findContradiction(followUp, index) !== undefined)
    .map((followUp) => followUp.finding)
    .toArray();
  const missing = foldChain(chain.slice(0, -1))
    .filter((finding) => UNRESOLVED_STATUSES.has(finding.status) && !index.followUps.has(finding.finding))
    .map((finding) => finding.finding);
  const untexted = options.requireTexts
    ? listReportedObservations(chain).filter((observation) => !index.texts.has(observation))
    : [];
  return { unruled, contradicting, missing, untexted };
}

/**
 * Seals the run: Refuses while an observation lacks a ruling, a follow-up's linked observation lacks the ruling that
 * its outcome needs, an unresolved finding of the chain lacks a follow-up, a reported observation lacks the finding
 * text that `options` requires, or an observation is consolidated into one that is not confirmed, and otherwise appends
 * the seal, which mints a finding for each confirmed observation that no follow-up cites, with the locations of each
 * observation consolidated into it after its own.
 */
export function sealRun(runDir: string, now: Date, options: SealOptions): StoredRecordOf<'seal'> {
  return withRunLock(runDir, () => {
    const chain = readChain(runDir);
    const head = requireHead(chain);
    const { index } = head;
    if (index.seal !== undefined) throw new CommandError('sealed-run', `${runDir} is sealed`);
    const { unruled, contradicting, missing, untexted } = listSealGaps(chain, options);
    if (unruled.length > 0) {
      throw new CommandError('missing-rulings', `observations without a ruling: ${unruled.join(', ')}`, {
        observations: unruled,
      });
    }
    if (contradicting.length > 0) {
      throw new CommandError(
        'contradicting-follow-ups',
        `follow-ups whose observation's ruling contradicts their outcome: ${contradicting.join(', ')}`,
        { findings: contradicting },
      );
    }
    if (missing.length > 0) {
      throw new CommandError('missing-follow-ups', `unresolved findings without a follow-up: ${missing.join(', ')}`, {
        findings: missing,
      });
    }
    if (untexted.length > 0) {
      throw new CommandError(
        'missing-finding-texts',
        `observations without an approved finding text: ${untexted.join(', ')}`,
        { observations: untexted },
      );
    }
    const unconfirmed = listUnconfirmedAbsorbers(index);
    if (unconfirmed.length > 0) {
      throw new CommandError(
        'invalid-records',
        `observations consolidated into one that is not confirmed: ${unconfirmed.join(', ')}`,
      );
    }
    const earlier = foldChain(chain.slice(0, -1)).map(({ finding }) => finding);
    const minted = planMint(index, earlier).map(({ finding, observation }) => ({
      finding,
      observation,
      evidence: copyEvidence(index, observation),
    }));
    const seal: StoredRecordOf<'seal'> = {
      id: `r-${head.records.length + 1}`,
      at: now.toISOString(),
      type: 'seal',
      by: HELPER,
      minted,
    };
    writeLine(runDir, seal);
    return seal;
  });
}

// region | Helpers

/** The record types that replace an earlier record of their own type and subject before the seal. */
type SupersedingType = 'acceptance' | 'finding-text' | 'follow-up' | 'observation-ruling';

/**
 * Appends the run record, resolving its predecessor, which must be a sealed run, and claiming it in the predecessor's
 * `successor.json`, so that a second run naming the same predecessor is refused as `forked-chain`.
 */
function appendRunRecord(
  runDir: string,
  input: Extract<RecordInput, { type: 'run' }>,
  stored: { id: string; at: string },
): StoredRecord {
  const runId = randomUUID();
  if (input.predecessor === null) {
    const record: StoredRecord = { ...stored, ...input, runId, predecessor: null };
    writeLine(runDir, record);
    return record;
  }
  const predecessorDir = input.predecessor;
  const predecessor = checkPredecessor(runDir, predecessorDir);
  claimSuccession(predecessorDir, { path: runDir, runId });
  const record: StoredRecord = { ...stored, ...input, runId, predecessor };
  try {
    writeLine(runDir, record);
  } catch (error) {
    rmSync(path.join(predecessorDir, SUCCESSOR_FILE), { force: true });
    throw error;
  }
  return record;
}

/**
 * Refuses an acceptance of a finding that the earlier chain does not contain or has resolved, and a withdrawal of a
 * finding without an acceptance in force, there or as the record that the withdrawal supersedes.
 */
function checkAcceptance(
  input: Extract<RecordInput, { type: 'acceptance' }>,
  head: ChainRun,
  finding: FindingStatus | undefined,
): void {
  if (finding === undefined) refuse(`the chain does not contain finding ${input.finding}`);
  if (!UNRESOLVED_STATUSES.has(finding.status)) {
    refuse(`${input.finding} is ${finding.status}, and only an unresolved finding takes an acceptance`);
  }
  const inForce = head.index.acceptances.get(input.finding);
  checkSupersession(head.records, head.index, input, inForce);
  if (input.decision === 'withdrawn' && finding.acceptance === null && inForce?.decision !== 'accepted') {
    refuse(`${input.finding} has no acceptance to withdraw`);
  }
}

/** Refuses a duplicate link to a finding outside the chain, and one that closes a cycle of duplicate links. */
function checkDuplicate(
  finding: string,
  target: string,
  findings: ReadonlyMap<string, FindingStatus>,
  index: RunIndex,
): void {
  if (!findings.has(target)) refuse(`the chain does not contain finding ${target}`);
  const links = new Map(findings.values().map((state) => [state.finding, state.duplicateOf]));
  for (const followUp of index.followUps.values()) links.set(followUp.finding, followUp.duplicateOf);
  links.set(finding, target);
  const seen = new Set<string>([finding]);
  for (let current = links.get(target); current !== undefined && current !== null; current = links.get(current)) {
    if (seen.has(current)) refuse(`${finding} as a duplicate of ${target} closes a cycle of duplicates`);
    seen.add(current);
  }
}

/**
 * Refuses a finding text for an observation that the run does not contain or whose ruling in force is not confirmed,
 * and one that does not supersede the text in force.
 */
function checkFindingText(input: Extract<RecordInput, { type: 'finding-text' }>, head: ChainRun): void {
  const { index } = head;
  requireObservation(index, input.observation);
  const decision = index.rulings.get(input.observation)?.ruling.decision;
  if (decision !== 'confirmed') {
    refuse(`${input.observation} is ${decision ?? 'not ruled'}, and only a confirmed observation takes a finding text`);
  }
  checkSupersession(head.records, index, input, index.texts.get(input.observation));
}

/**
 * Refuses a follow-up of a finding that the earlier chain does not contain or found a duplicate, one that does not
 * supersede the follow-up in force, a duplicate link that the chain refuses, and an outcome that contradicts the
 * ruling on its observation.
 */
function checkFollowUp(
  input: Extract<RecordInput, { type: 'follow-up' }>,
  head: ChainRun,
  findings: ReadonlyMap<string, FindingStatus>,
): void {
  const { index } = head;
  const finding = findings.get(input.finding);
  if (finding === undefined) refuse(`the chain does not contain finding ${input.finding}`);
  if (finding.status === 'duplicate-of') refuse(`${input.finding} is a duplicate, which takes no follow-up`);
  if (input.observation !== null) requireObservation(index, input.observation);
  checkSupersession(head.records, index, input, index.followUps.get(input.finding));
  if (input.duplicateOf !== null) checkDuplicate(input.finding, input.duplicateOf, findings, index);
  const contradiction = findContradiction(input, index);
  if (contradiction !== undefined) refuse(contradiction);
}

/**
 * Refuses an observation, an advisory record, a ruling, a follow-up, an acceptance, a finding text, or a match that the
 * run or its chain contradicts.
 */
function checkRecord(input: AppendableRecordInput, head: ChainRun, earlier: readonly FindingStatus[]): void {
  const { index } = head;
  const findings = new Map(earlier.map((finding) => [finding.finding, finding]));
  switch (input.type) {
    case 'observation':
      if (index.observations.has(input.observation)) refuse(`the run already has observation ${input.observation}`);
      if (input.carriedFrom !== null) {
        const carried = findings.get(input.carriedFrom);
        if (carried === undefined) refuse(`the chain does not contain finding ${input.carriedFrom}`);
        if (!UNRESOLVED_STATUSES.has(carried.status)) {
          refuse(`${input.carriedFrom} is ${carried.status}, and only an unresolved finding is carried`);
        }
      }
      return;
    case 'match': {
      const finding = findings.get(input.finding);
      if (finding === undefined) refuse(`the chain does not contain finding ${input.finding}`);
      if (finding.status === 'duplicate-of') refuse(`${input.finding} is a duplicate, which takes no match`);
      if (input.observation !== null) requireObservation(index, input.observation);
      return;
    }
    case 'refutation':
    case 'recommendation':
    case 'challenge':
      requireObservation(index, input.observation);
      return;
    case 'observation-ruling':
      requireObservation(index, input.observation);
      checkSupersession(head.records, index, input, index.rulings.get(input.observation));
      return;
    case 'acceptance':
      checkAcceptance(input, head, findings.get(input.finding));
      return;
    case 'follow-up':
      checkFollowUp(input, head, findings);
      return;
    case 'finding-text':
      checkFindingText(input, head);
  }
}

/**
 * Refuses a ruling, a follow-up, an acceptance, or a finding text that names a subject which already has a record in
 * force without superseding it, and a `supersedes` that does not name the record in force for the same subject.
 */
function checkSupersession(
  records: readonly StoredRecord[],
  index: RunIndex,
  input: Extract<RecordInput, { type: SupersedingType }>,
  inForce: StoredRecordOf<SupersedingType> | undefined,
): void {
  const subject =
    input.type === 'observation-ruling' || input.type === 'finding-text' ? input.observation : input.finding;
  if (input.supersedes === null) {
    if (inForce !== undefined) refuse(`${subject} already has ${inForce.id}; supersede it to replace it`);
    return;
  }
  const target = records.find((record) => record.id === input.supersedes);
  if (target === undefined || target.type !== input.type || index.superseded.has(target.id)) {
    refuse(`${input.supersedes} is not a ${input.type} in force in this run`);
  }
  if (target.id !== inForce?.id) refuse(`${input.supersedes} does not concern ${subject}`);
}

/**
 * Claims the predecessor for `successor` with an exclusive create, replacing a claim whose run directory no longer
 * exists.
 */
function claimSuccession(predecessorDir: string, successor: { path: string; runId: string }): void {
  const file = path.join(predecessorDir, SUCCESSOR_FILE);
  const text = `${JSON.stringify(successor, null, 2)}\n`;
  try {
    writeFileSync(file, text, { flag: 'wx' });
    return;
  } catch (error) {
    if (!isFileExistsError(error)) throw error;
  }
  const claimant = readClaimantPath(file);
  if (claimant !== undefined && existsSync(claimant)) {
    throw new CommandError('forked-chain', `${claimant} already follows ${predecessorDir}`, { successor: claimant });
  }
  writeFileSync(file, text);
}

/** Returns an observation's evidence, without its record fields, as a minted finding's evidence. */
function copyEvidence(index: RunIndex, observation: string): StoredRecordOf<'seal'>['minted'][number]['evidence'] {
  const record = readObservationEvidence(index, observation);
  if (record === undefined) throw new CommandError('invalid-records', `the run does not contain ${observation}`);
  const { id: _id, at: _at, by: _by, type: _type, ...evidence } = record;
  return evidence;
}

/**
 * Lists the head's observations whose finding the report shows: each confirmed observation that the seal would mint,
 * and each confirmed one that an `open` follow-up in force cites, in observation order.
 */
function listReportedObservations(chain: readonly ChainRun[]): string[] {
  const { index } = requireHead(chain);
  const earlier = foldChain(chain.slice(0, -1)).map(({ finding }) => finding);
  const minted = planMint(index, earlier).map(({ observation }) => observation);
  const cited = index.followUps
    .values()
    .flatMap(({ outcome, observation }) => (outcome === 'open' && observation !== null ? [observation] : []))
    .filter((observation) => index.rulings.get(observation)?.ruling.decision === 'confirmed')
    .toArray();
  return [...new Set([...minted, ...cited])].toSorted(
    (left, right) => parseFindingNumber(left) - parseFindingNumber(right),
  );
}

/** Lists each observation whose ruling in force consolidates it into an observation that is not confirmed. */
function listUnconfirmedAbsorbers(index: RunIndex): string[] {
  return index.rulings
    .values()
    .filter(
      ({ ruling }) =>
        ruling.decision === 'consolidated' &&
        ruling.into.some((target) => index.rulings.get(target)?.ruling.decision !== 'confirmed'),
    )
    .map(({ observation }) => observation)
    .toArray()
    .toSorted();
}

/** Returns why a follow-up's outcome disagrees with the ruling in force on its linked observation, or undefined. */
function findContradiction(
  followUp: Pick<StoredRecordOf<'follow-up'>, 'finding' | 'observation' | 'outcome'>,
  index: RunIndex,
): string | undefined {
  if (followUp.observation === null) return undefined;
  const decision = index.rulings.get(followUp.observation)?.ruling.decision;
  if (decision === undefined) return undefined;
  const needed = followUp.outcome === 'open' ? 'confirmed' : 'rejected';
  if (decision === needed) return undefined;
  return `\`${followUp.outcome}\` for ${followUp.finding} needs ${followUp.observation} ${needed}, but it is ${decision}`;
}

/** Returns whether a filesystem error reports that the file exists. */
function isFileExistsError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

/** Returns the run directory that a successor claim names, or undefined for a claim that cannot be read. */
function readClaimantPath(file: string): string | undefined {
  try {
    const claim: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof claim === 'object' && claim !== null && 'path' in claim && typeof claim.path === 'string') {
      return claim.path;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** Throws `invalid-input` with `message`. */
function refuse(message: string): never {
  throw new CommandError('invalid-input', message);
}

/** Returns the chain's head run. */
function requireHead(chain: readonly ChainRun[]): ChainRun {
  const head = chain.at(-1);
  if (head === undefined) throw new CommandError('missing-records', 'the chain does not contain a run');
  return head;
}

/** Refuses an observation ID that the run does not contain. */
function requireObservation(index: RunIndex, observation: string): void {
  if (!index.observations.has(observation)) refuse(`the run does not contain observation ${observation}`);
}

/** Runs `action` while holding the run's records lock, refusing a held lock as `locked-run`. */
function withRunLock<Result>(runDir: string, action: () => Result): Result {
  const lock = path.join(runDir, RECORDS_LOCK_FILE);
  try {
    writeFileSync(lock, `${process.pid}\n`, { flag: 'wx' });
  } catch (error) {
    if (isFileExistsError(error)) {
      throw new CommandError('locked-run', `${lock} exists: another command is appending, or one stopped mid-append`);
    }
    throw new CommandError('command-failed', `cannot create ${lock}: ${describeError(error)}`);
  }
  try {
    return action();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Appends one record as a line of the run's `records.jsonl`. */
function writeLine(runDir: string, record: StoredRecord): void {
  appendFileSync(path.join(runDir, RECORDS_FILE), `${JSON.stringify(record)}\n`, 'utf8');
}

// endregion | Helpers

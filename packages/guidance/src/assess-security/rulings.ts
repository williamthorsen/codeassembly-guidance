/**
 * Derives the observation rulings that the reviewer's dispositions of a run's finding rows state, the follow-ups that
 * the reviewer's outcomes of its follow-up rows state, the acceptances that the reviewer transcribes from the client,
 * and the finding texts that the reviewer approves.
 */
import { CommandError } from './command-error.ts';
import type { FollowUpRow, QueueFile } from './queue-schemas.ts';
import type { RunIndex } from './records-file.ts';
import { type RecordInput, RecordInputSchema, type StoredRecordOf } from './records-schemas.ts';
import type { AcceptanceEntry, Dispositions, FindingTexts, FollowUpEntry } from './report-input-schemas.ts';
import type { ResolvedDisposition } from './run-record-schemas.ts';

type AcceptanceInput = Extract<RecordInput, { type: 'acceptance' }>;
type FindingTextInput = Extract<RecordInput, { type: 'finding-text' }>;
type FollowUpInput = Extract<RecordInput, { type: 'follow-up' }>;
type RulingInput = Extract<RecordInput, { type: 'observation-ruling' }>;

/**
 * Builds the acceptance that each entry of `dispositions.json`'s `acceptances` states, by the entry's or the file's
 * reviewer, and returns those that differ from the acceptance in force in the run, each superseding it, with the count
 * already in force as stated. An entry that the acceptance record refuses is `invalid-input`.
 */
export function planAcceptances(
  dispositions: Dispositions,
  index: RunIndex,
): { acceptances: AcceptanceInput[]; unchanged: number } {
  const acceptances: AcceptanceInput[] = [];
  let unchanged = 0;
  const entries = dispositions.acceptances ?? [];
  for (const entry of entries) {
    const acceptance = buildAcceptance(entry, entry.reviewer ?? dispositions.reviewer);
    const inForce = index.acceptances.get(entry.finding);
    if (inForce !== undefined && isSameAcceptance(acceptance, inForce)) {
      unchanged += 1;
      continue;
    }
    acceptances.push({ ...acceptance, supersedes: inForce?.id ?? null });
  }
  return { acceptances, unchanged };
}

/**
 * Builds the follow-up that each entry of `dispositions.json`'s `followUps` states, by the entry's or the file's
 * reviewer, and returns those that differ from the follow-up in force, each superseding it, with the count already in
 * force as stated. An entry rests on its row's linked observation unless it names a finding row of its own. An entry
 * for a finding without a follow-up row, an observation that names a row other than a finding row, `not-retested` for
 * a finding that a finding row retests, and an entry that the follow-up record refuses are `invalid-input`.
 */
export function planFollowUps(
  queue: QueueFile,
  dispositions: Dispositions,
  index: RunIndex,
): { followUps: FollowUpInput[]; unchanged: number } {
  const rowOf = new Map(queue.rows.map((row) => [row.id, row]));
  const followUps: FollowUpInput[] = [];
  let unchanged = 0;
  const entries = dispositions.followUps ?? [];
  for (const entry of entries) {
    const row = rowOf.get(entry.finding);
    if (row?.type !== 'follow-up') refuse(`${entry.finding} is not a follow-up row of the queue`);
    if (entry.observation !== undefined && rowOf.get(entry.observation)?.type !== 'finding') {
      refuse(`the follow-up of ${entry.finding} names ${entry.observation}, which is not a finding row`);
    }
    const linked = row.link?.row ?? null;
    if (entry.outcome === 'not-retested' && linked !== null) {
      refuse(`${entry.finding} is retested by ${linked}, so its follow-up cannot be \`not-retested\``);
    }
    const followUp = buildFollowUp(entry, row, entry.reviewer ?? dispositions.reviewer);
    const inForce = index.followUps.get(entry.finding);
    if (inForce !== undefined && isSameFollowUp(followUp, inForce)) {
      unchanged += 1;
      continue;
    }
    followUps.push({ ...followUp, supersedes: inForce?.id ?? null });
  }
  return { followUps, unchanged };
}

/**
 * Builds the finding text that each entry of `finding-texts.json` states for its row's observation, `O{nn}` for
 * `M{nn}`, by the entry's or the file's reviewer, and returns those that differ from the text in force, each
 * superseding it, with the count already in force as stated. An entry for a row that is not a finding row of the queue
 * is `invalid-input`.
 */
export function planTexts(
  file: FindingTexts,
  queue: QueueFile,
  index: RunIndex,
): { texts: FindingTextInput[]; unchanged: number } {
  const findingRows = new Set(queue.rows.filter(({ type }) => type === 'finding').map(({ id }) => id));
  const texts: FindingTextInput[] = [];
  let unchanged = 0;
  for (const entry of file.texts) {
    if (!findingRows.has(entry.row)) refuse(`finding-texts.json: the queue has no finding row ${entry.row}`);
    if (entry.condition !== undefined) {
      refuse(`finding-texts.json: ${entry.row} states a condition, which only \`convert\` records`);
    }
    const { title, description, attackPath, fix, locations, weakness } = entry;
    const text: FindingTextInput = {
      type: 'finding-text',
      by: { kind: 'person', name: entry.reviewer ?? file.reviewer },
      observation: `O${entry.row.slice(1)}`,
      title,
      description,
      attackPath,
      fix,
      ...(locations !== undefined && { locations }),
      ...(weakness !== undefined && { weakness }),
      supersedes: null,
    };
    const inForce = index.texts.get(text.observation);
    if (inForce !== undefined && isSameText(text, inForce)) {
      unchanged += 1;
      continue;
    }
    texts.push({ ...text, supersedes: inForce?.id ?? null });
  }
  return { texts, unchanged };
}

/**
 * Builds the ruling of each finding row's observation, `O{nn}` for `M{nn}`, and returns those that differ from the
 * ruling in force, each superseding it, with the count of rulings already in force as stated. A ruling on an
 * observation that the run does not contain, or that consolidates its observation into one, is `invalid-input`.
 */
export function planRulings(
  dispositions: readonly ResolvedDisposition[],
  index: RunIndex,
): { rulings: RulingInput[]; unchanged: number } {
  const rulings: RulingInput[] = [];
  let unchanged = 0;
  for (const disposition of dispositions) {
    if (disposition.type !== 'finding') continue;
    const ruling = buildRuling(disposition);
    const named = [ruling.observation, ...(ruling.ruling.decision === 'consolidated' ? ruling.ruling.into : [])];
    const missing = named.find((observation) => !index.observations.has(observation));
    if (missing !== undefined) {
      throw new CommandError('invalid-input', `the run does not contain observation ${missing}`);
    }
    const inForce = index.rulings.get(ruling.observation);
    if (inForce !== undefined && isSameRuling(ruling, inForce)) {
      unchanged += 1;
      continue;
    }
    rulings.push({ ...ruling, supersedes: inForce?.id ?? null });
  }
  return { rulings, unchanged };
}

// region | Helpers

/** The outcomes that rest on an observation of the run. */
const OBSERVED_OUTCOMES: ReadonlySet<string> = new Set(['open', 'fixed', 'false-positive']);

/** Builds the acceptance that one entry states, without its `supersedes`. */
function buildAcceptance(entry: AcceptanceEntry, reviewer: string): AcceptanceInput {
  const parsed = RecordInputSchema.safeParse({
    type: 'acceptance',
    by: { kind: 'person', name: reviewer },
    finding: entry.finding,
    decision: entry.decision,
    decidedBy: entry.decidedBy,
    decidedOn: entry.decidedOn,
    severity: entry.severity ?? null,
    supersedes: null,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => issue.message).join('; ');
    refuse(`the acceptance of ${entry.finding}: ${issues}`);
  }
  if (parsed.data.type !== 'acceptance') throw new Error('an acceptance input parsed as another record type');
  return parsed.data;
}

/**
 * Builds the follow-up that one entry states, without its `supersedes`, taking the row's linked observation for an
 * outcome that rests on one when the entry names none.
 */
function buildFollowUp(entry: FollowUpEntry, row: FollowUpRow, reviewer: string): FollowUpInput {
  const linked = row.link?.row ?? null;
  const findingRow = entry.observation ?? (OBSERVED_OUTCOMES.has(entry.outcome) ? linked : null);
  const parsed = RecordInputSchema.safeParse({
    type: 'follow-up',
    by: { kind: 'person', name: reviewer },
    finding: entry.finding,
    outcome: entry.outcome,
    observation: findingRow === null ? null : `O${findingRow.slice(1)}`,
    duplicateOf: entry.duplicateOf ?? null,
    reason: entry.reason,
    supersedes: null,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => issue.message).join('; ');
    refuse(`the follow-up of ${entry.finding}: ${issues}`);
  }
  if (parsed.data.type !== 'follow-up') throw new Error('a follow-up input parsed as another record type');
  return parsed.data;
}

/** Returns whether a derived acceptance states what the acceptance in force states, by the same reviewer. */
function isSameAcceptance(acceptance: AcceptanceInput, inForce: StoredRecordOf<'acceptance'>): boolean {
  return (
    acceptance.decision === inForce.decision &&
    acceptance.decidedBy === inForce.decidedBy &&
    acceptance.decidedOn === inForce.decidedOn &&
    acceptance.severity === inForce.severity &&
    acceptance.by.name === inForce.by.name
  );
}

/** Returns whether a derived follow-up states what the follow-up in force states, by the same reviewer. */
function isSameFollowUp(followUp: FollowUpInput, inForce: StoredRecordOf<'follow-up'>): boolean {
  return (
    followUp.outcome === inForce.outcome &&
    followUp.observation === inForce.observation &&
    followUp.duplicateOf === inForce.duplicateOf &&
    followUp.reason === inForce.reason &&
    followUp.by.name === inForce.by.name
  );
}

/** Returns whether a derived finding text states what the text in force states, by the same reviewer. */
function isSameText(text: FindingTextInput, inForce: StoredRecordOf<'finding-text'>): boolean {
  return (
    text.title === inForce.title &&
    text.description === inForce.description &&
    text.attackPath === inForce.attackPath &&
    text.fix === inForce.fix &&
    JSON.stringify(text.locations) === JSON.stringify(inForce.locations) &&
    JSON.stringify(text.weakness) === JSON.stringify(inForce.weakness) &&
    text.by.name === inForce.by.name
  );
}

/** Builds the ruling that one finding row's disposition states, without its `supersedes`. */
function buildRuling(disposition: ResolvedDisposition): RulingInput {
  const observation = `O${disposition.row.slice(1)}`;
  const by = { kind: 'person', name: disposition.reviewer } as const;
  const base = { type: 'observation-ruling', by, observation, reason: disposition.reason, supersedes: null } as const;
  if (disposition.disposition === 'rejected') return { ...base, ruling: { decision: 'rejected' } };
  if (disposition.disposition === 'consolidated') {
    const into = (disposition.into ?? []).map((row) => `O${row.slice(1)}`);
    return { ...base, ruling: { decision: 'consolidated', into } };
  }
  const { severity } = disposition;
  if (severity === null) {
    throw new CommandError('invalid-input', `${disposition.row} is ${disposition.disposition} without a severity`);
  }
  const { likelihood, impact, condition } = severity;
  return { ...base, ruling: { decision: 'confirmed', likelihood, impact, condition } };
}

/** Returns whether a derived ruling states what the ruling in force states, by the same reviewer. */
function isSameRuling(ruling: RulingInput, inForce: StoredRecordOf<'observation-ruling'>): boolean {
  if (ruling.reason !== inForce.reason || ruling.by.name !== inForce.by.name) return false;
  const [derived, recorded] = [ruling.ruling, inForce.ruling];
  if (derived.decision === 'consolidated' || recorded.decision === 'consolidated') {
    if (derived.decision !== 'consolidated' || recorded.decision !== 'consolidated') return false;
    return derived.into.toSorted().join(',') === recorded.into.toSorted().join(',');
  }
  if (derived.decision === 'rejected' || recorded.decision === 'rejected')
    return derived.decision === recorded.decision;
  return (
    derived.likelihood === recorded.likelihood &&
    derived.impact === recorded.impact &&
    derived.condition === recorded.condition
  );
}

/** Throws `invalid-input` with `message`. */
function refuse(message: string): never {
  throw new CommandError('invalid-input', message);
}

// endregion | Helpers

/** Derives the observation rulings that the reviewer's dispositions of a run's finding rows state. */
import { CommandError } from './command-error.ts';
import type { RunIndex } from './records-file.ts';
import type { RecordInput, StoredRecordOf } from './records-schemas.ts';
import type { ResolvedDisposition } from './schemas.ts';

type RulingInput = Extract<RecordInput, { type: 'observation-ruling' }>;

/**
 * Builds the ruling of each finding row's observation, `O{nn}` for `M{nn}`, and returns those that differ from the
 * ruling in force, each superseding it, with the count of rulings already in force as stated.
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
    if (!index.observations.has(ruling.observation)) {
      throw new CommandError('invalid-input', `the run does not contain observation ${ruling.observation}`);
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

/** Builds the ruling that one finding row's disposition states, without its `supersedes`. */
function buildRuling(disposition: ResolvedDisposition): RulingInput {
  const observation = `O${disposition.row.slice(1)}`;
  const by = { kind: 'person', name: disposition.reviewer } as const;
  const base = { type: 'observation-ruling', by, observation, reason: disposition.reason, supersedes: null } as const;
  if (disposition.disposition === 'rejected') return { ...base, ruling: { decision: 'rejected' } };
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
  if (derived.decision === 'rejected' || recorded.decision === 'rejected')
    return derived.decision === recorded.decision;
  return (
    derived.likelihood === recorded.likelihood &&
    derived.impact === recorded.impact &&
    derived.condition === recorded.condition
  );
}

// endregion | Helpers

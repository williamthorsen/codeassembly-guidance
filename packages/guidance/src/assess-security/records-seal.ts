/** The seal of a run: the gaps that block it, and the record that mints each finding from its confirmed observation. */
import {
  type ChainRun,
  foldChain,
  parseFindingNumber,
  planMint,
  readChain,
  UNRESOLVED_STATUSES,
} from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { findContradiction, requireHead, withRunLock, writeLine } from './records.ts';
import { readObservationEvidence, type RunIndex } from './records-file.ts';
import type { StoredRecordOf } from './records-schemas.ts';

/**
 * The author of every record that the helper writes itself: the run manifest, the observations, the matches, and the
 * seal.
 */
export const HELPER = { kind: 'agent', name: 'assess-security' } as const;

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

// endregion | Helpers

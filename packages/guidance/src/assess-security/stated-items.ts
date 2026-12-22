/**
 * The merged item and the observation of a flaw that a lens did not report: one that `match` carries from an earlier
 * finding, or one that the reviewer adds at stage 5.
 */
import { CommandError } from './command-error.ts';
import { type Position, type Score, severityOf } from './input-schemas.ts';
import { type LensSource, listReferences, readLensFile } from './lens-file.ts';
import type { MergedItem } from './merge-schemas.ts';
import type { AppendableRecordInput } from './records.ts';
import { HELPER } from './records-seal.ts';

/** A flaw as the match agent or the reviewer states it, under one lens entry. */
export interface StatedFlaw {
  label: string;
  lens: string;
  entry: string;
  file: string;
  startLine: number;
  endLine: number | null;
  locations?: Position[] | undefined;
  flaw: string;
  attackPath: string;
  fix: string;
  likelihood: Score;
  impact: Score;
  condition: string | null;
}

/** Where a stated flaw comes from: the earlier finding that `match` carries, or the reviewer's addition. */
export type StatedOrigin =
  { kind: 'carried'; finding: string } | { kind: 'added'; reviewer: string; round: number; reason: string };

/**
 * Builds the merged item and the observation of one stated flaw, taking the lens entry's references from the lens
 * file. An entry that the lens file lacks is `invalid-input`, and `hint` says what to do instead.
 */
export function buildStatedItem(
  stated: StatedFlaw,
  id: string,
  briefDir: string,
  origin: StatedOrigin,
  hint: string,
): { item: MergedItem; observation: AppendableRecordInput } {
  const source: LensSource = origin.kind === 'carried' ? { finding: origin.finding } : { added: id };
  const lens = readLensFile(stated.lens, source, briefDir);
  const lensEntry = lens.entries.get(stated.entry);
  if (lensEntry === undefined) {
    throw new CommandError('invalid-input', `the lens ${stated.lens} has no entry ${stated.entry}; ${hint}`);
  }
  const { label, file, startLine, endLine, flaw, attackPath, fix, likelihood, impact, condition } = stated;
  const locations = (stated.locations ?? [{ file, startLine, endLine }]).map((position) => ({
    ...position,
    sources: [],
  }));
  const evidence = { lens: stated.lens, entry: stated.entry, attackPath, fix };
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
    ...(origin.kind === 'carried'
      ? { carried: { finding: origin.finding, ...evidence } }
      : { added: { reviewer: origin.reviewer, round: origin.round, reason: origin.reason, ...evidence } }),
  };
  const observation: AppendableRecordInput = {
    type: 'observation',
    by: origin.kind === 'carried' ? HELPER : { kind: 'person', name: origin.reviewer },
    observation: `O${id.slice(1)}`,
    label,
    entry: stated.entry,
    file,
    startLine,
    endLine,
    locations,
    flaw,
    attackPath,
    fix,
    references: listReferences(lens, lensEntry),
    sources: [],
    carriedFrom: origin.kind === 'carried' ? origin.finding : null,
    ...(origin.kind === 'added' && { addedBy: origin.reviewer }),
  };
  return { item, observation };
}

/** A finding as the report states it, built from its queue row, its lens evidence, and its approved text. */
import type { FindingText } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import { resolveItemSources, resolveLensEntry } from './finding-evidence.ts';
import type { Location, Score, Severity } from './input-schemas.ts';
import type { LensEntries } from './lens-entries.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { joinLocations, listLocations } from './locations.ts';
import type { MergedItem } from './merge-schemas.ts';
import type { QueueRow, ScoredSeverity } from './queue-schemas.ts';
import type { FindingFollowUp } from './report-retest.ts';
import type { ResolvedDisposition } from './run-record-schemas.ts';

/** A confirmed or changed finding, with its resolved severity, its entry, and each source's attack path and fix. */
export interface ReportFinding {
  id: string;
  label: string;
  entry: string;
  entryName: string;
  severity: Severity;
  likelihood: Score;
  impact: Score;
  condition: string | null;
  file: string;
  startLine: number;
  endLine: number | null;
  /** Every location of the flaw, the primary location first, each with the lens findings that report it there. */
  locations: Location[];
  flaw: string;
  disposition: 'changed' | 'confirmed';
  sources: Array<{ reference: string; attackPath: string; fix: string }>;
  closedTraces: string[];
  /** The standard's sources, then the entry's CWE IDs. */
  references: string[];
  /** The IDs of the open questions on which the finding's severity depends. */
  questions: string[];
  /** In a retest, the finding's status and history; null in a first review. */
  followUp: FindingFollowUp | null;
  /** The client-facing text that the reviewer approved, which the report shows in place of the lens wording. */
  text: ReportText | null;
}

/** A finding's client-facing text, as the reviewer approved it. */
export type ReportText = Pick<FindingText, 'attackPath' | 'description' | 'fix' | 'title'>;

/**
 * Builds a report finding from a merged item, its disposition, its sources, and its lens entry, with the locations of
 * each item consolidated into it after its own. A carried item, which has no lens sources, takes its lens entry, attack
 * path, and fix from the evidence that `match` stored on it, as one source named by its earlier finding.
 */
export function buildFinding(
  item: Extract<QueueRow, { type: 'finding' }>['item'],
  severity: ScoredSeverity,
  disposition: ResolvedDisposition,
  reports: readonly NamedLensReport[],
  lenses: ReadonlyMap<string, LensEntries>,
  questionsOf: ReadonlyMap<string, string[]>,
  absorbed: readonly MergedItem[] = [],
): ReportFinding {
  const evidence =
    item.carried === undefined ? resolveLensEvidence(item, reports, lenses) : resolveCarried(item.carried, lenses);
  const { label, entry, name, references, sources } = evidence;
  return {
    id: item.id,
    label,
    entry,
    entryName: name,
    severity: severity.severity,
    likelihood: severity.likelihood,
    impact: severity.impact,
    condition: severity.condition,
    file: item.file,
    startLine: item.startLine,
    endLine: item.endLine,
    locations: joinLocations(
      listLocations(item),
      absorbed.map((other) => listLocations(other)),
    ),
    flaw: item.flaw,
    disposition: disposition.disposition === 'changed' ? 'changed' : 'confirmed',
    sources,
    closedTraces: (item.closedFlows ?? []).map(({ outcome }) => outcome),
    references,
    questions: questionsOf.get(item.id) ?? [],
    followUp: null,
    text: null,
  };
}

// region | Helpers

/** A report finding's lens label and entry, its references, and the attack path and fix of each of its sources. */
interface FindingEvidence {
  label: string;
  entry: string;
  name: string;
  references: string[];
  sources: ReportFinding['sources'];
}

/** Resolves a carried item's evidence from the lens entry that `match` stored on it. */
function resolveCarried(
  carried: NonNullable<MergedItem['carried']>,
  lenses: ReadonlyMap<string, LensEntries>,
): FindingEvidence {
  const lens = lenses.get(carried.lens);
  if (lens === undefined) throw new Error(`the lens ${carried.lens} was not read`);
  const lensEntry = lens.entries.get(carried.entry);
  if (lensEntry === undefined) {
    throw new CommandError('invalid-input', `the lens ${carried.lens} has no entry ${carried.entry}`);
  }
  return {
    label: lens.label,
    entry: carried.entry,
    name: lensEntry.name,
    references: [...lens.sources, ...lensEntry.cwes],
    sources: [{ reference: carried.finding, attackPath: carried.attackPath, fix: carried.fix }],
  };
}

/** Resolves a lens item's evidence from its label source and its sources. */
function resolveLensEvidence(
  item: MergedItem,
  reports: readonly NamedLensReport[],
  lenses: ReadonlyMap<string, LensEntries>,
): FindingEvidence {
  const { sources, labelSource } = resolveItemSources(item.id, item.sources, reports);
  const { entry, name, references } = resolveLensEntry(labelSource, lenses);
  return {
    label: labelSource.report.lens.label,
    entry,
    name,
    references,
    sources: sources.map(({ reference, finding }) => ({ reference, attackPath: finding.attackPath, fix: finding.fix })),
  };
}

// endregion | Helpers

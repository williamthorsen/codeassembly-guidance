/** Reads every location of one flaw, and the headline severity of a flaw scored more than one way. */
import type { Location, Position, Score, Severity } from './input-schemas.ts';

/** Something that states one flaw's primary location, and every location when its writer recorded them. */
export interface LocatedHolder {
  file: string;
  startLine: number;
  endLine: number | null;
  locations?: ReadonlyArray<Position & { sources?: readonly string[] }> | undefined;
  sources?: readonly string[] | undefined;
}

/** A finding's client-facing text, with the locations that the client was given when the reviewer approved them. */
export interface ApprovedTextHolder {
  locations?: readonly Position[] | undefined;
}

/** One scored severity of a flaw. */
interface Scored {
  severity: Severity;
  likelihood: Score;
  impact: Score;
}

const SEVERITY_RANK: Readonly<Record<Severity, number>> = { low: 0, medium: 1, high: 2, critical: 3 };

/**
 * Returns the highest of the severities, a tie broken by the higher likelihood, then the higher impact, or undefined
 * when there are none.
 */
export function findHeadlineSeverity<Value extends Scored>(severities: readonly Value[]): Value | undefined {
  let headline: Value | undefined;
  for (const candidate of severities) {
    if (headline === undefined || compareScored(candidate, headline) > 0) headline = candidate;
  }
  return headline;
}

/**
 * Returns the locations of a flaw followed by each location of the flaws joined to it, in order, leaving out a
 * position already listed.
 */
export function joinLocations(own: readonly Location[], joined: ReadonlyArray<readonly Location[]>): Location[] {
  const listed = new Set(own.map(formatPositionKey));
  const locations = [...own];
  for (const location of joined.flat()) {
    const key = formatPositionKey(location);
    if (listed.has(key)) continue;
    listed.add(key);
    locations.push(location);
  }
  return locations;
}

/**
 * Returns every location of the flaw, the primary location first, a position without sources taking none. A holder
 * written before locations were recorded has one: its primary location, with all of its sources.
 */
export function listLocations(holder: LocatedHolder): Location[] {
  if (holder.locations !== undefined) {
    return holder.locations.map(({ file, startLine, endLine, sources }) => ({
      file,
      startLine,
      endLine,
      sources: [...(sources ?? [])],
    }));
  }
  const { file, startLine, endLine } = holder;
  return [{ file, startLine, endLine, sources: [...(holder.sources ?? [])] }];
}

/**
 * Returns the locations that the client was given for a finding: those of its approved text, each without sources,
 * when the text states them, and every location of its evidence otherwise.
 */
export function resolveFindingLocations(evidence: LocatedHolder, text: ApprovedTextHolder | null): Location[] {
  if (text?.locations === undefined) return listLocations(evidence);
  return text.locations.map(({ file, startLine, endLine }) => ({ file, startLine, endLine, sources: [] }));
}

/** Returns the evidence with the finding's client-facing locations in place of its own, the first as its primary. */
export function withFindingLocations<Holder extends LocatedHolder>(
  evidence: Holder,
  text: ApprovedTextHolder | null,
): Holder & { locations: Location[] } {
  const locations = resolveFindingLocations(evidence, text);
  const [primary] = locations;
  if (primary === undefined) throw new Error('a finding has at least one location');
  const { file, startLine, endLine } = primary;
  return { ...evidence, file, startLine, endLine, locations };
}

// region | Helpers

/** Orders two scored severities by severity, then likelihood, then impact, the higher one first. */
function compareScored(a: Scored, b: Scored): number {
  return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.likelihood - b.likelihood || a.impact - b.impact;
}

/** Formats a location's position as a key that identifies it among a flaw's locations. */
function formatPositionKey({ file, startLine, endLine }: Position): string {
  return JSON.stringify([file, startLine, endLine]);
}

// endregion | Helpers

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

// region | Helpers

/** Orders two scored severities by severity, then likelihood, then impact, the higher one first. */
function compareScored(a: Scored, b: Scored): number {
  return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.likelihood - b.likelihood || a.impact - b.impact;
}

// endregion | Helpers

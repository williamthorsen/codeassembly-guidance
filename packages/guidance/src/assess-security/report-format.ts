/**
 * The formatting of a report finding's single facts, such as its heading, severity, status, and origin, and the lists
 * and tables that the blocks render.
 */
import type { FindingAcceptance } from './chain-status.ts';
import type { LocatedHolder } from './locations.ts';
import { formatLocations, formatPrimaryLocation, renderTable } from './markdown.ts';
import type { ScoredSeverity } from './queue-schemas.ts';
import type { ReportFinding } from './report-finding.ts';
import type { FindingOrigin, ResolvedFinding } from './report-retest.ts';

/** The mark of a severity that a finding does not have, on either side of a retest's severity pair. */
const NO_SEVERITY = '—';

/** How many characters of an origin commit's SHA a location cites. */
const ORIGIN_SHA_LENGTH = 12;

/** Ends a sentence with a period, unless it already ends with terminal punctuation. */
export function endSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Formats the client's acceptance of a finding's risk: the severity accepted, who decided, and when. A stale one also
 * states the finding's current severity.
 */
export function formatAcceptance(acceptance: FindingAcceptance, finding: ReportFinding): string {
  const decision = `accepted at ${acceptance.severity} by ${acceptance.decidedBy} on ${acceptance.decidedOn}`;
  return acceptance.state === 'held' ? decision : `${decision}; stale, because the finding is now ${finding.severity}`;
}

/** Formats a finding's category as `{label} {entry}: {name}`, without the name when the finding has none. */
export function formatCategory({
  label,
  entry,
  entryName,
}: Pick<ReportFinding, 'entry' | 'entryName' | 'label'>): string {
  return entryName === '' ? `${label} ${entry}` : `${label} ${entry}: ${entryName}`;
}

/**
 * Formats a finding's location as a code span: its current one, or, for a finding that was not retested, the one at
 * its origin commit, with that commit's short SHA.
 */
export function formatCurrentOrOrigin(finding: ReportFinding): string {
  if (finding.followUp?.status === 'not-retested') return formatOrigin(finding.followUp.origin);
  return `\`${formatPrimaryLocation(toLocated(finding))}\``;
}

/** Formats a finding's entry as `{entry} {name}`, without the name when the finding has none. */
export function formatEntry({ entry, entryName }: Pick<ReportFinding, 'entry' | 'entryName'>): string {
  return entryName === '' ? entry : `${entry} ${entryName}`;
}

/**
 * Formats a finding's heading, which the condensed entries name as the place of the full entry: its approved title, or
 * its entry when it has no text.
 */
export function formatFindingHeading(finding: Pick<ReportFinding, 'entry' | 'entryName' | 'id' | 'text'>): string {
  return `${finding.id}: ${finding.text?.title ?? formatEntry(finding)}`;
}

/**
 * Formats where a finding was first reported, as its primary location, followed by `(+N)` when it has N more, or as
 * every location when `every` is set, and the short SHA of its origin commit.
 */
export function formatOrigin(origin: FindingOrigin, every = false): string {
  const place = every
    ? formatLocations(origin, { attributed: false, code: true })
    : `\`${formatPrimaryLocation(origin)}\``;
  return `${place} at \`${origin.commit.slice(0, ORIGIN_SHA_LENGTH)}\``;
}

/** Formats paths as a comma-separated list of code spans, or `none`. */
export function formatPaths(values: readonly string[]): string {
  return values.map((value) => `\`${value}\``).join(', ') || 'none';
}

/** Formats the status of a finding that a run resolved, naming a duplicate's target. */
export function formatResolvedStatus({ status, duplicateOf }: ResolvedFinding): string {
  if (status === 'duplicate-of') return `duplicate of ${duplicateOf ?? 'another finding'}`;
  return status === 'false-positive' ? 'false positive' : 'fixed';
}

/** Formats a severity as `{severity} (L{l}×I{i})`, without its condition, which an open question states. */
export function formatScoredSeverity({
  severity,
  likelihood,
  impact,
}: Pick<ScoredSeverity, 'impact' | 'likelihood' | 'severity'>): string {
  return `${severity} (L${likelihood}×I${impact})`;
}

/**
 * Formats a retest's severity as `{earlier} → {current}`, with a dash for a side that the finding does not have, and
 * as one dash when it has neither.
 */
export function formatSeverityPair(
  earlier: ScoredSeverity | null,
  current: ScoredSeverity | ReportFinding | null,
): string {
  if (earlier === null && current === null) return NO_SEVERITY;
  const [from, to] = [earlier, current].map((side) => (side === null ? NO_SEVERITY : formatScoredSeverity(side)));
  return `${from} → ${to}`;
}

/**
 * Returns one field of a finding's approved text, or else lists the distinct values of that field of its sources: one
 * paragraph, or one item per source.
 */
export function formatSourceField(finding: ReportFinding, field: 'attackPath' | 'fix'): string {
  if (finding.text !== null) return finding.text[field];
  const distinct = [...new Set(finding.sources.map((source) => source[field]))];
  if (distinct.length === 1) return distinct[0] ?? '';
  return finding.sources.map((source) => `- ${source.reference}: ${source[field]}`).join('\n');
}

/** Formats a finding's cell in the summary of findings: its ID, followed by its approved title when it has one. */
export function formatSummaryItem({ id, text }: Pick<ReportFinding, 'id' | 'text'>): string {
  return text === null ? id : `${id}: ${text.title}`;
}

/**
 * Formats the status of a finding that counts as current risk, marking a regression; undefined in a first review. A
 * finding whose risk the client accepted at its current severity is `risk accepted`, and one whose severity has
 * changed since keeps its status, marked as a stale acceptance.
 */
export function formatStatus({ followUp }: ReportFinding): string | undefined {
  if (followUp === null) return undefined;
  const retested = followUp.status !== 'not-retested';
  if (followUp.acceptance?.state === 'held') return retested ? 'risk accepted' : 'risk accepted (not retested)';
  const regression = followUp.regressed ? ' (regression)' : '';
  const status = retested ? `open${regression}` : 'not retested';
  return followUp.acceptance === null ? status : `${status}, risk acceptance stale`;
}

/** Returns a finding's locations without its sources, which state the lens evidence rather than its places. */
export function toLocated({ file, startLine, endLine, locations }: ReportFinding): LocatedHolder {
  return { file, startLine, endLine, locations };
}

export const NONE = 'None.';

/** Renders a bullet list, or `None.` for an empty one. */
export function renderList(items: readonly string[], ordered = false): string {
  if (items.length === 0) return NONE;
  return items.map((item, index) => `${ordered ? `${index + 1}.` : '-'} ${item}`).join('\n');
}

/** Renders a table, or `None.` when it has no rows. */
export function renderTableOrNone(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  return rows.length === 0 ? NONE : renderTable(header, rows);
}

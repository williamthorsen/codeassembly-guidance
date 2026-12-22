/** The formatting of a queue row's fields for the reviewer's view, shared by `queue.html` and `queue.md`. */
import { SEVERITIES, type Severity } from './input-schemas.ts';
import { formatEntry, formatLocations, formatSeverity } from './markdown.ts';
import { listSeverities, splitReportName } from './queue.ts';
import type { ChallengeItem } from './queue-input-schemas.ts';
import type { FindingRow, FollowUpRow, QueueFile, SensitiveRow } from './queue-schemas.ts';

/** Formats a follow-up row's allowed outcomes, each as `` `{outcome}` `` and its condition, separated by semicolons. */
export function formatAllowedOutcomes({ allowed }: FollowUpRow): string {
  return allowed
    .map(({ outcome, condition }) => (condition === null ? `\`${outcome}\`` : `\`${outcome}\` ${condition}`))
    .join('; ');
}

/**
 * Formats a challenge as `agree: {argument}`, or as `disagrees, would be {disposition}: {argument}`, followed by the
 * evidence that the challenger read, or `—` before the challenge step.
 */
export function formatChallenge(challenge: Omit<ChallengeItem, 'row'> | null | undefined): string {
  if (challenge === null || challenge === undefined) return '—';
  const { verdict, disposition, likelihood, impact, condition, into, argument, evidence } = challenge;
  const evidenceList = ` (${evidence.join(', ')})`;
  if (verdict === 'agree' || disposition === undefined) return `agrees: ${argument}${evidenceList}`;
  return `disagrees, would be ${formatEntry({ disposition, likelihood, impact, condition, into, reason: argument })}${evidenceList}`;
}

/** Formats the closed traces on which a finding depended, each as its flow and what the read found, or nothing. */
export function formatClosedFlows({ item }: FindingRow): string {
  return (item.closedFlows ?? []).map(({ flow, outcome }) => `${flow}: ${outcome}`).join('; ');
}

/** Formats a finding's confidence, noting a finding seen in passing. */
export function formatConfidence({ item }: FindingRow): string {
  return item.seenInPassing ? `${item.confidence}, seen in passing` : item.confidence;
}

/** Formats a recorded reading depth for the queue's header, as `, reading depth: {depth} ({reason})`. */
export function formatDepth(readingDepth: QueueFile['readingDepth']): string {
  return readingDepth === undefined ? '' : `, reading depth: ${readingDepth.depth} (${readingDepth.reason})`;
}

/**
 * Formats each earlier finding of a finding row as `{finding} linked` or `{finding} carried`, with its status before
 * this run, so that a link to a fixed finding reads as a possible regression.
 */
export function formatEarlierMatches({ earlier }: FindingRow): string {
  return earlier
    .map(
      ({ finding, kind, status }) => `${finding} ${kind === 'link' ? 'linked' : 'carried'}, ${status} before this run`,
    )
    .join('; ');
}

/** Formats a finding's lens severities, separated by semicolons. */
export function formatLensSeverities({ item }: FindingRow): string {
  return item.severities.map((severity) => formatSeverity(severity)).join('; ');
}

/** Formats a follow-up row's linked observation: the finding row, how it is linked, and how it is decided so far. */
export function formatLinkedObservation({ link }: FollowUpRow): string {
  if (link === null) return 'none recorded by `match`';
  if (link.row === null) return `outside the export: ${link.reason ?? 'no reason recorded'}`;
  const decided =
    link.decision === null ? 'without a ruling or a recommendation' : `${link.decision} by ${link.source ?? 'the run'}`;
  const reason = link.reason === null ? '' : ` Match reason: ${link.reason}`;
  return `${link.row}, ${link.kind === 'carried' ? 'carried' : 'linked'}, ${decided}.${reason}`;
}

/** Formats a follow-up row's prefilled outcome as `` `{outcome}`: {reason} ``, or `none`. */
export function formatPrefill({ prefill }: FollowUpRow): string {
  return prefill === null ? 'none' : `\`${prefill.outcome}\`: ${prefill.reason}`;
}

/** Formats a line range as `L{start}–{end}`, or `L{start}` for a single line. */
export function formatRange(startLine: number, endLine: number): string {
  return startLine === endLine ? `L${startLine}` : `L${startLine}–${endLine}`;
}

/**
 * Formats the lens reports that read a sensitive file as `{label}, batch {n}`, separated by semicolons, or `no lens`.
 * A queue from an earlier helper names each report by the stem of its name.
 */
export function formatReaders({ readers, reports }: NonNullable<SensitiveRow['byFile']>[number]): string {
  const listed =
    readers ??
    reports.map((name) => {
      const { stem, batch } = splitReportName(name);
      return { label: stem, batch };
    });
  if (listed.length === 0) return 'no lens';
  return listed.map(({ label, batch }) => (batch === null ? label : `${label}, batch ${batch}`)).join('; ');
}

/** Formats the refuter's verdict as `{verdict} at {severity}: {argument}`, marking an argument made from memory. */
export function formatRefutation({ refutation }: FindingRow): string {
  const memory = refutation.fromMemory ? ' (from memory)' : '';
  return `${refutation.verdict} at ${formatSeverity(refutation.severity)}: ${refutation.argument}${memory}`;
}

/** Lists the fields of a finding that the reviewer rules on, as label and text. */
export function listFindingFields(row: FindingRow): Array<[string, string]> {
  const closedTraces: Array<[string, string]> =
    row.item.closedFlows === undefined ? [] : [['Closed traces', formatClosedFlows(row)]];
  const earlier: Array<[string, string]> =
    row.earlier.length === 0 ? [] : [['Earlier findings', formatEarlierMatches(row)]];
  const added = row.item.added;
  const origin: Array<[string, string]> =
    added === undefined
      ? []
      : [['Origin', `raised by ${added.reviewer} at stage 5, round ${added.round}: ${added.reason}`]];
  return [
    ...origin,
    ['Location', formatLocations(row.item, { attributed: true, code: false })],
    ['Flaw', row.item.flaw],
    ['Lens severity', formatLensSeverities(row)],
    ...closedTraces,
    ...earlier,
    ['Confidence', formatConfidence(row)],
    ['Refuter', formatRefutation(row)],
    ['Recommendation', formatEntry(row.recommendation)],
    ['Challenge', formatChallenge(row.challenge)],
  ];
}

/** Lists the fields of a follow-up row that the reviewer answers, as label and text. */
export function listFollowUpFields(row: FollowUpRow): Array<[string, string]> {
  const severity = row.severity === null ? '' : ` at ${formatSeverity(row.severity)}`;
  const recorded: Array<[string, string]> =
    row.followUp === null ? [] : [['Recorded follow-up', formatRecordedFollowUp(row.followUp)]];
  return [
    ['Earlier finding', row.evidence.flaw],
    ['Location', formatLocations(row.evidence, { attributed: false, code: false })],
    ['Status before this run', `${row.status}${severity}`],
    ['Linked observation', formatLinkedObservation(row)],
    ['Allowed outcomes', formatAllowedOutcomes(row)],
    ['Prefilled outcome', formatPrefill(row)],
    ...recorded,
  ];
}

/** Returns the highest severity that a lens or a `changed` recommendation gives a finding. */
export function readTopSeverity(row: FindingRow): Severity {
  const severities = listSeverities(row.item, row.recommendation);
  return SEVERITIES.find((severity) => severities.includes(severity)) ?? 'low';
}

// region | Helpers

/** Formats a recorded follow-up as `` `{outcome}` `` with what it names, its reviewer, and its reason. */
function formatRecordedFollowUp(followUp: NonNullable<FollowUpRow['followUp']>): string {
  const { outcome, observation, duplicateOf, reviewer, reason } = followUp;
  const named = duplicateOf ?? (observation === null ? null : `M${observation.slice(1)}`);
  return `\`${outcome}\`${named === null ? '' : ` ${named}`} by ${reviewer}: ${reason}`;
}

// endregion | Helpers

/** The detailed-findings entry of a reported finding, in full, and of a resolved one. */
import { formatLocations } from './markdown.ts';
import type { ReportFinding } from './report-finding.ts';
import {
  endSentence,
  formatAcceptance,
  formatCategory,
  formatFindingHeading,
  formatOrigin,
  formatResolvedStatus,
  formatSeverityPair,
  formatSourceField,
  formatStatus,
  renderList,
  toLocated,
} from './report-format.ts';
import type { ResolvedFinding } from './report-retest.ts';

/**
 * Renders a finding's full entry. In a retest, the entry states the finding's status and its earlier and current
 * severity; a finding that no lens observed again says so and gives its location at its origin commit, and a finding
 * not retested gives that location and the reviewer's reason in place of a current location.
 */
export function renderFullFinding(finding: ReportFinding): string {
  const { followUp } = finding;
  const location = formatLocations(toLocated(finding), { attributed: true, code: true });
  const retested = followUp?.status !== 'not-retested';
  const facts = [
    `- **Category**: ${formatCategory(finding)}`,
    ...(finding.addedBy === null ? [] : [`- **Origin**: Raised in review by ${finding.addedBy}`]),
    ...(followUp === null
      ? [`- **Severity**: ${finding.severity}, likelihood ${finding.likelihood} × impact ${finding.impact}`]
      : [
          `- **Status**: ${formatStatus(finding)}`,
          ...(followUp.acceptance === null
            ? []
            : [`- **Risk acceptance**: ${formatAcceptance(followUp.acceptance, finding)}`]),
          `- **Severity**: ${formatSeverityPair(followUp.earlierSeverity, finding)}`,
        ]),
    ...(retested ? [`- **${finding.locations.length > 1 ? 'Locations' : 'Location'}**: ${location}`] : []),
    ...(followUp !== null && !followUp.observedByLens
      ? [`- **Location at its origin commit**: ${formatOrigin(followUp.origin, true)}`]
      : []),
    ...(finding.questions.length > 0 ? [`- **Depends on**: ${finding.questions.join(', ')}`] : []),
  ];
  const unobserved =
    followUp === null || followUp.observedByLens
      ? []
      : [
          retested
            ? '**Not observed again**: No lens reported this flaw in this retest. The reviewer confirmed it against the current code.'
            : `**Not retested**: ${endSentence(followUp.reason ?? 'not recorded')} ${finding.text === null ? 'The description, the attack path, and the fix are those of the origin commit.' : 'The description, the attack path, and the fix are those that the reviewer last approved.'}`,
        ];
  return [
    `### ${formatFindingHeading(finding)}`,
    facts.join('\n'),
    ...unobserved,
    `**Description**: ${finding.text?.description ?? finding.flaw}`,
    `**Attack path**:\n\n${formatSourceField(finding, 'attackPath')}`,
    `**Fix**:\n\n${formatSourceField(finding, 'fix')}`,
    ...(finding.closedTraces.length > 0 ? [`**Traces closed in review**:\n\n${renderList(finding.closedTraces)}`] : []),
    `**References**:\n\n${renderList(finding.references)}`,
  ].join('\n\n');
}

/** Renders the entry of a finding that this run resolved: its status, its earlier severity, and the reason. */
export function renderResolvedFinding(finding: ResolvedFinding): string {
  return [
    `### ${formatFindingHeading(finding)}`,
    [
      `- **Category**: ${formatCategory(finding)}`,
      `- **Status**: ${formatResolvedStatus(finding)}`,
      `- **Severity**: ${formatSeverityPair(finding.earlierSeverity, null)}`,
      `- **Location at its origin commit**: ${formatOrigin(finding.origin, true)}`,
    ].join('\n'),
    `**Description**: ${finding.text?.description ?? finding.flaw}`,
    `**Reviewer's reason**: ${finding.reason}`,
  ].join('\n\n');
}

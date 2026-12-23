/** The Markdown of each block that a report template places. */
import { formatFilesRead } from './attestation.ts';
import { type Score, severityOf } from './input-schemas.ts';
import { formatPrimaryLocation, renderTable } from './markdown.ts';
import type { ReportResult } from './report.ts';
import { renderFullFinding, renderResolvedFinding } from './report-entries.ts';
import {
  endSentence,
  formatCategory,
  formatCurrentOrOrigin,
  formatEntry,
  formatFindingHeading,
  formatOrigin,
  formatPaths,
  formatResolvedStatus,
  formatScoredSeverity,
  formatSeverityPair,
  formatStatus,
  formatSummaryItem,
  NONE,
  renderList,
  renderTableOrNone,
  toLocated,
} from './report-format.ts';
import { formatLimitOrigin, type RenderedLimit, renderLimits } from './report-limitations.ts';
import type { ReportBlock } from './report-template.ts';

/** What a block renders from: the report, and the brief's likelihood and impact definitions. */
export interface BlockContext {
  report: ReportResult;
  severityDefinitions: string;
}

const SCORES: readonly Score[] = [1, 2, 3];
const SCORE_NAMES: Readonly<Record<Score, string>> = { 1: 'Low', 2: 'Medium', 3: 'High' };

/** The renderer of each block, which takes whether the template asks for its condensed form. */
const BLOCK_RENDERERS: Readonly<Record<ReportBlock, (context: BlockContext, condensed: boolean) => string>> = {
  'coverage-groups': renderCoverageGroups,
  'detailed-findings': renderDetailedFindings,
  'dismissed-leads': renderDismissedLeads,
  'executive-summary': renderExecutiveSummary,
  header: renderHeader,
  limitations: renderLimitations,
  'other-rows': renderOtherRows,
  recommendations: renderRecommendations,
  'risk-matrix': renderRiskMatrix,
  'scope-and-method': renderScopeAndMethod,
  'severity-scale': renderSeverityScale,
  'summary-of-findings': renderSummaryOfFindings,
  themes: renderThemes,
  'untraced-flows': renderUntracedFlows,
};

/** Renders one block, in its condensed form when asked. */
export function renderBlock(block: ReportBlock, condensed: boolean, context: BlockContext): string {
  return BLOCK_RENDERERS[block](context, condensed);
}

// region | Helpers

/** The coverage result, and the disposition of each group of unread files. */
function renderCoverageGroups({ report }: BlockContext): string {
  const { counts, complete, groups } = report.coverage;
  const line = `${counts.filesRead} of ${counts.readableFiles} readable files read; coverage is ${complete ? 'complete' : 'incomplete'}.`;
  if (groups.length === 0) return line;
  const rows = groups.map((group) => [group.id, group.directory, String(group.count), group.disposition, group.reason]);
  return `${line}\n\n${renderTable(['Row', 'Directory', 'Unread files', 'Disposition', 'Reason'], rows)}`;
}

/**
 * Each final finding in full, under a heading of its own; or, condensed, one item per finding that names its full
 * entry for the attack path, the references, and the open questions. In a retest, each finding also states its status
 * and its earlier and current severity, and each finding that this run resolved follows, with the reviewer's reason.
 */
function renderDetailedFindings({ report }: BlockContext, condensed: boolean): string {
  const resolved = report.resolved.filter(({ setByThisRun }) => setByThisRun);
  if (report.findings.length === 0 && resolved.length === 0) return NONE;
  if (condensed) {
    return [
      ...report.findings.map((finding) => {
        const fix = finding.text?.fix ?? [...new Set(finding.sources.map(({ fix: text }) => text))].join(' ');
        const name = finding.text?.title ?? formatEntry(finding);
        const description = finding.text?.description ?? finding.flaw;
        const location = formatCurrentOrOrigin(finding);
        const status = formatStatus(finding);
        const severity =
          finding.followUp === null
            ? formatScoredSeverity(finding)
            : `${status}, ${formatSeverityPair(finding.followUp.earlierSeverity, finding)}`;
        return `- **${finding.id}** ${name}, ${severity}, ${location}: ${endSentence(description)} **Fix**: ${endSentence(fix)} The attack path, the references, and the open questions are under "${formatFindingHeading(finding)}".`;
      }),
      ...resolved.map(
        (finding) =>
          `- **${finding.id}** ${finding.text?.title ?? formatEntry(finding)}, ${formatResolvedStatus(finding)}, ${formatSeverityPair(finding.earlierSeverity, null)}: ${endSentence(finding.reason)}`,
      ),
    ].join('\n');
  }
  return [...report.findings.map(renderFullFinding), ...resolved.map(renderResolvedFinding)].join('\n\n');
}

/** Each dismissed scanner lead, with why it was dismissed and its disposition. */
function renderDismissedLeads({ report }: BlockContext): string {
  const rows = report.others
    .filter(({ type }) => type === 'dismissed-lead')
    .map((row) => [row.id, row.subject, row.detail ?? '—', row.disposition, row.reason, row.reviewer]);
  return renderTableOrNone(['Row', 'Lead', 'Why dismissed', 'Disposition', 'Reason', 'Reviewer'], rows);
}

/** The overall risk and summary, the critical and high findings, and what to fix first. */
function renderExecutiveSummary({ report }: BlockContext): string {
  const { overallRisk, text } = report.summary;
  const risk = overallRisk.charAt(0).toUpperCase() + overallRisk.slice(1);
  const urgent = report.findings
    .filter(({ severity }) => severity === 'critical' || severity === 'high')
    .map((finding) => `${formatFindingHeading(finding)}, ${finding.severity}`);
  return [
    `**Overall risk**: ${risk}.`,
    text,
    '**The findings that matter most**:',
    urgent.length === 0 ? 'None of the findings is critical or high.' : renderList(urgent),
    '**What to do first**:',
    renderList(report.recommendations.first, true),
  ].join('\n\n');
}

/**
 * The commit, the brief's version, the purpose, and a risk-based reading depth with its reason, opened by a
 * preliminary marking for the interim variant.
 */
function renderHeader({ report }: BlockContext): string {
  const { depth, reason } = report.readingDepth;
  const atDepth =
    depth === 'risk-based' ? `, at a risk-based reading depth: ${endSentence(reason ?? 'not recorded')}` : '.';
  const purpose = report.deliverable
    ? `for a review${atDepth}`
    : `for a rehearsal${atDepth} It records data about the procedure and is not deliverable.`;
  const preliminary =
    report.template.variant === 'interim'
      ? 'This is a preliminary findings list, delivered before a retest; the final report supersedes it. '
      : '';
  return `${preliminary}This report covers commit \`${report.commit}\` under version ${report.briefVersion} of the security-review brief, ${purpose}`;
}

/**
 * Each tool not run, then each test not run or other limit, with its reason, engagement term, and, once the reviewer
 * recorded a limit, its origin; then each open question once, with its findings and its effect; then the rating rule;
 * then each question for the client. The condensed form puts each limit on a line.
 */
function renderLimitations({ report }: BlockContext, condensed: boolean): string {
  const tools = report.limitations.tools.map(({ name, status, reason, term }) => ({
    subject: `${name} (${status})`,
    reason: reason ?? 'not recorded',
    term,
  }));
  const fromReviewer = report.limitations.other.some(({ origin }) => origin.kind === 'reviewer');
  const other = report.limitations.other.map(({ id, subject, origin, area, ...rest }) => ({
    area,
    limit: {
      ...rest,
      subject: id === null ? subject : `${id}: ${subject}`,
      ...(fromReviewer && { origin: formatLimitOrigin(origin) }),
    },
  }));
  const { clientQuestions } = report.limitations;
  const questions =
    report.questions.length === 0
      ? NONE
      : report.questions
          .map(
            ({ id, question, findings, effect }) =>
              `- **${id}**: ${question}\n  - Findings: ${findings.join(', ')}\n  - Effect: ${effect}`,
          )
          .join('\n');
  return [
    '**Tools not run**:',
    renderLimits(tools, 'Tool', condensed),
    '**Tests not run and other limits**:',
    ...renderGroupedLimits(other, condensed),
    '**Open questions**:',
    questions,
    ...(report.ratingRule === null ? [] : [`**Rating rule**: ${report.ratingRule}`]),
    ...(clientQuestions.length === 0
      ? []
      : [
          '**Questions for the client**:',
          renderList(clientQuestions.map(({ limit, subject, question }) => `**${limit}** (${subject}): ${question}`)),
        ]),
  ].join('\n\n');
}

/**
 * Renders the limits as one block, or, once a limit states its area, one block per area, under the area's name, in
 * order of first appearance.
 */
function renderGroupedLimits(
  limits: ReadonlyArray<{ area: string | undefined; limit: RenderedLimit }>,
  condensed: boolean,
): string[] {
  if (limits.every(({ area }) => area === undefined)) {
    return [
      renderLimits(
        limits.map(({ limit }) => limit),
        'Test or limit',
        condensed,
      ),
    ];
  }
  const groups = Map.groupBy(limits, ({ area }) => area ?? 'Other');
  return groups
    .entries()
    .flatMap(([area, members]) => [
      `*${area}*:`,
      renderLimits(
        members.map(({ limit }) => limit),
        'Limit',
        condensed,
      ),
    ])
    .toArray();
}

/**
 * The findings rejected in review, and each sensitive-code row with the files that the reviewer read.
 */
function renderOtherRows({ report }: BlockContext): string {
  const rejected = report.others
    .filter(({ type }) => type === 'finding')
    .map((row) => [row.id, row.subject, row.disposition, row.reason, row.reviewer]);
  const sensitive = report.sensitive.map((row) => [
    row.id,
    row.path,
    formatFilesRead(row),
    row.filesNotRead.join(', ') || '—',
  ]);
  return [
    '**Findings rejected in review**:',
    renderTableOrNone(['Row', 'Subject', 'Disposition', 'Reason', 'Reviewer'], rejected),
    '**Sensitive code, as read**:',
    renderTableOrNone(['Row', 'Path', 'Reviewed by a person', 'Not yet reviewed by a person'], sensitive),
  ].join('\n\n');
}

/** What to fix first, in order, and the further work that would cover what the review did not. */
function renderRecommendations({ report }: BlockContext): string {
  const { first, furtherWork } = report.recommendations;
  return ['**Fix first**:', renderList(first, true), '**Further work**:', renderList(furtherWork)].join('\n\n');
}

/** The severity grid with each finding's ID in the cell of its likelihood and impact. */
function renderRiskMatrix({ report }: BlockContext): string {
  return renderTable(
    [String.raw`Likelihood \ Impact`, ...SCORES.map((impact) => `${SCORE_NAMES[impact]} (${impact})`)],
    SCORES.toReversed().map((likelihood) => [
      `**${SCORE_NAMES[likelihood]} (${likelihood})**`,
      ...SCORES.map((impact) => report.matrix[`${likelihood}x${impact}`].join(', ')),
    ]),
  );
}

/**
 * The commit, the scope and its exclusions, each lens with its edition and category limit, each tool with its version
 * and status, the reading depth, and the coverage with each group of unread files and why it went unread. The
 * condensed form states each fact on one line.
 */
function renderScopeAndMethod({ report }: BlockContext, condensed: boolean): string {
  const { scope, exclude, lenses, tools } = report.scope;
  const { depth, reason } = report.readingDepth;
  const { counts, groups } = report.coverage;
  const depthLine = depth === 'risk-based' ? `risk-based: ${endSentence(reason ?? 'not recorded')}` : 'full.';
  const coverageLine = `${counts.filesRead} of ${counts.readableFiles} readable files read.`;
  const unread = groups.map(
    (group) =>
      `\`${group.directory}\`, ${group.count} unread ${group.count === 1 ? 'file' : 'files'}: ${endSentence(group.unreadReason)}`,
  );
  if (condensed) {
    return renderList([
      `**Commit**: \`${report.commit}\``,
      `**Scope**: ${formatPaths(scope)}; excluded: ${formatPaths(exclude)}`,
      `**Lenses**: ${lenses.map(({ standard, edition }) => `${standard} ${edition}`).join('; ')}`,
      `**Tools**: ${tools.map(({ name, status }) => (status === 'ran' ? name : `${name} (${status})`)).join(', ') || 'none'}`,
      `**Reading depth**: ${depthLine}`,
      `**Coverage**: ${coverageLine}${unread.length === 0 ? '' : ` Unread: ${unread.join(' ')}`}`,
    ]);
  }
  const lensLines = lenses.map(({ standard, edition, categories, passing }) => {
    const limit = categories === null ? 'every entry' : `entries ${categories.join(', ')}`;
    const seen = passing.length === 0 ? '' : `, and ${passing.join(', ')} when seen in passing`;
    return `  - ${standard}, edition ${edition}: ${limit}${seen}`;
  });
  const toolLines = tools.map(
    ({ name, version, status }) => `  - ${name}${version === null ? '' : ` ${version}`}: ${status}`,
  );
  return [
    `- **Commit**: \`${report.commit}\``,
    `- **Scope**: ${formatPaths(scope)}`,
    `- **Excluded**: ${formatPaths(exclude)}`,
    `- **Lenses**:\n${lensLines.join('\n')}`,
    `- **Tools**:${toolLines.length === 0 ? ' none' : `\n${toolLines.join('\n')}`}`,
    `- **Reading depth**: ${depthLine}`,
    `- **Coverage**: ${coverageLine}${unread.length === 0 ? '' : `\n${unread.map((line) => `  - ${line}`).join('\n')}`}`,
  ].join('\n');
}

/** The severity grid, then the brief's likelihood and impact definitions; condensed, the grid alone. */
function renderSeverityScale({ severityDefinitions }: BlockContext, condensed: boolean): string {
  const grid = renderTable(
    [String.raw`Likelihood \ Impact`, ...SCORES.map((impact) => `${SCORE_NAMES[impact]} (${impact})`)],
    SCORES.toReversed().map((likelihood) => [
      `**${SCORE_NAMES[likelihood]} (${likelihood})**`,
      ...SCORES.map((impact) => `${likelihood * impact} ${severityOf(likelihood, impact)}`),
    ]),
  );
  return condensed ? grid : `Severity is likelihood multiplied by impact.\n\n${grid}\n\n${severityDefinitions}`;
}

/**
 * One table of the final findings, in the report's order, with the open questions on which each depends. In a retest,
 * the table also states each finding's status and its earlier and current severity, and lists every resolved finding
 * of the chain after the findings that count as current risk. A resolved finding, and one that was not retested, gives
 * its location at its origin commit, with that commit's short SHA.
 */
function renderSummaryOfFindings({ report }: BlockContext): string {
  const hasQuestions = report.findings.some(({ questions }) => questions.length > 0);
  const isRetest = report.resolved.length > 0 || report.findings.some(({ followUp }) => followUp !== null);
  return renderTableOrNone(
    [
      'Item',
      'Category',
      ...(isRetest ? ['Status'] : []),
      'Severity',
      'Location',
      ...(hasQuestions ? ['Open questions'] : []),
    ],
    [
      ...report.findings.map((finding) => [
        formatSummaryItem(finding),
        formatCategory(finding),
        ...(isRetest ? [formatStatus(finding) ?? '—'] : []),
        finding.followUp === null
          ? formatScoredSeverity(finding)
          : formatSeverityPair(finding.followUp.earlierSeverity, finding),
        finding.followUp?.status === 'not-retested'
          ? formatOrigin(finding.followUp.origin)
          : formatPrimaryLocation(toLocated(finding)),
        ...(hasQuestions ? [finding.questions.join(', ') || '—'] : []),
      ]),
      ...report.resolved.map((finding) => [
        formatSummaryItem(finding),
        formatCategory(finding),
        formatResolvedStatus(finding),
        formatSeverityPair(finding.earlierSeverity, null),
        formatOrigin(finding.origin),
        ...(hasQuestions ? ['—'] : []),
      ]),
    ],
  );
}

/** Each theme, with its highest severity, its root cause, its findings by their headings, and its fix. */
function renderThemes({ report }: BlockContext): string {
  if (report.themes.length === 0) return NONE;
  const findingOf = new Map(report.findings.map((finding) => [finding.id, finding]));
  return report.themes
    .map(({ id, rootCause, findings, fix, severity }) => {
      const listed = findings.map((finding) => {
        const found = findingOf.get(finding);
        return found === undefined ? finding : formatFindingHeading(found);
      });
      return [
        `- **${id}**, ${severity}: ${endSentence(rootCause)}`,
        `  - Findings: ${listed.join('; ')}`,
        `  - Fix: ${endSentence(fix)}`,
      ].join('\n');
    })
    .join('\n');
}

/** Each flow that a lens could not trace to its end, with the findings that depend on it and its disposition. */
function renderUntracedFlows({ report }: BlockContext): string {
  const rows = report.others
    .filter(({ type }) => type === 'untraced-flow')
    .map((row) => [row.id, row.subject, row.detail ?? '—', row.disposition, row.reason, row.reviewer]);
  return renderTableOrNone(['Row', 'Where the trace stopped', 'Findings', 'Disposition', 'Reason', 'Reviewer'], rows);
}

// endregion | Helpers

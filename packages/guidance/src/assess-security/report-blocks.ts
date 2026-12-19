/** The Markdown of each block that a report template places. */
import { formatFilesRead } from './attestation.ts';
import { type Score, severityOf } from './input-schemas.ts';
import { formatLocation, renderTable } from './markdown.ts';
import type { ReportFinding, ReportResult } from './report.ts';
import type { ReportBlock } from './report-template.ts';

/** What a block renders from: the report, and the brief's likelihood and impact definitions. */
export interface BlockContext {
  report: ReportResult;
  severityDefinitions: string;
}

const SCORES: readonly Score[] = [1, 2, 3];
const SCORE_NAMES: Readonly<Record<Score, string>> = { 1: 'Low', 2: 'Medium', 3: 'High' };

const NONE = 'None.';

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
  'untraced-flows': renderUntracedFlows,
};

/** Renders one block, in its condensed form when asked. */
export function renderBlock(block: ReportBlock, condensed: boolean, context: BlockContext): string {
  return BLOCK_RENDERERS[block](context, condensed);
}

// region | Helpers

/** Ends a sentence with a period, unless it already ends with terminal punctuation. */
function endSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Formats a finding's category as `{label} {entry}: {name}`. */
function formatCategory(finding: ReportFinding): string {
  return `${finding.label} ${finding.entry}: ${finding.entryName}`;
}

/** Formats a finding's heading, which the condensed entries name as the place of the full entry. */
function formatFindingHeading(finding: ReportFinding): string {
  return `${finding.id}: ${finding.entry} ${finding.entryName}`;
}

/** Formats paths as a comma-separated list of code spans, or `none`. */
function formatPaths(values: readonly string[]): string {
  return values.map((value) => `\`${value}\``).join(', ') || 'none';
}

/** Formats a severity as `{severity} (L{l}×I{i})`, without its condition, which an open question states. */
function formatScoredSeverity({ severity, likelihood, impact }: ReportFinding): string {
  return `${severity} (L${likelihood}×I${impact})`;
}

/** Lists the distinct values of one field of a finding's sources: one paragraph, or one item per source. */
function formatSourceField(finding: ReportFinding, field: 'attackPath' | 'fix'): string {
  const distinct = [...new Set(finding.sources.map((source) => source[field]))];
  if (distinct.length === 1) return distinct[0] ?? '';
  return finding.sources.map((source) => `- ${source.reference}: ${source[field]}`).join('\n');
}

/** Renders limits as a table of subject, reason, and engagement term; condensed, as one line each. */
function renderLimits(
  limits: ReadonlyArray<{ subject: string; reason: string; term: string | null }>,
  header: string,
  condensed: boolean,
): string {
  if (!condensed) {
    return renderTableOrNone(
      [header, 'Reason', 'Engagement term'],
      limits.map(({ subject, reason, term }) => [subject, reason, term ?? '—']),
    );
  }
  return renderList(
    limits.map(({ subject, reason, term }) => {
      const cited = term === null ? '' : ` Engagement term: ${endSentence(term)}`;
      return `${subject}: ${endSentence(reason)}${cited}`;
    }),
  );
}

/** Renders a bullet list, or `None.` for an empty one. */
function renderList(items: readonly string[], ordered = false): string {
  if (items.length === 0) return NONE;
  return items.map((item, index) => `${ordered ? `${index + 1}.` : '-'} ${item}`).join('\n');
}

/** Renders a table, or `None.` when it has no rows. */
function renderTableOrNone(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  return rows.length === 0 ? NONE : renderTable(header, rows);
}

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
 * entry for the attack path, the references, and the open questions.
 */
function renderDetailedFindings({ report }: BlockContext, condensed: boolean): string {
  if (report.findings.length === 0) return NONE;
  if (condensed) {
    return report.findings
      .map((finding) => {
        const fix = [...new Set(finding.sources.map(({ fix: text }) => text))].join(' ');
        const location = formatLocation(finding.file, finding.startLine, finding.endLine);
        return `- **${finding.id}** ${finding.entry} ${finding.entryName}, ${formatScoredSeverity(finding)}, \`${location}\`: ${endSentence(finding.flaw)} **Fix**: ${endSentence(fix)} The attack path, the references, and the open questions are under "${formatFindingHeading(finding)}".`;
      })
      .join('\n');
  }
  return report.findings
    .map((finding) => {
      const facts = [
        `- **Category**: ${formatCategory(finding)}`,
        `- **Severity**: ${finding.severity}, likelihood ${finding.likelihood} × impact ${finding.impact}`,
        `- **Location**: \`${formatLocation(finding.file, finding.startLine, finding.endLine)}\``,
        ...(finding.questions.length > 0 ? [`- **Depends on**: ${finding.questions.join(', ')}`] : []),
      ];
      return [
        `### ${formatFindingHeading(finding)}`,
        facts.join('\n'),
        `**Description**: ${finding.flaw}`,
        `**Attack path**:\n\n${formatSourceField(finding, 'attackPath')}`,
        `**Fix**:\n\n${formatSourceField(finding, 'fix')}`,
        ...(finding.closedTraces.length > 0
          ? [`**Traces closed in review**:\n\n${renderList(finding.closedTraces)}`]
          : []),
        `**References**:\n\n${renderList(finding.references)}`,
      ].join('\n\n');
    })
    .join('\n\n');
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
 * Each tool not run, then each test not run or other limit, with its reason and engagement term; then each open
 * question once, with its findings and its effect; then the rating rule. The condensed form puts each limit on a line.
 */
function renderLimitations({ report }: BlockContext, condensed: boolean): string {
  const tools = report.limitations.tools.map(({ name, status, reason, term }) => ({
    subject: `${name} (${status})`,
    reason: reason ?? 'not recorded',
    term,
  }));
  const { other } = report.limitations;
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
    renderLimits(other, 'Test or limit', condensed),
    '**Open questions**:',
    questions,
    ...(report.ratingRule === null ? [] : [`**Rating rule**: ${report.ratingRule}`]),
  ].join('\n\n');
}

/**
 * The findings rejected in review, in a retest each earlier finding as the reviewer rechecked it, and each
 * sensitive-code row with the files that the reviewer read.
 */
function renderOtherRows({ report }: BlockContext): string {
  const rejected = report.others
    .filter(({ type }) => type === 'finding')
    .map((row) => [row.id, row.subject, row.disposition, row.reason, row.reviewer]);
  const earlier = report.others
    .filter(({ type }) => type === 'earlier-finding')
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
    ...(earlier.length === 0
      ? []
      : [
          '**Earlier findings, as rechecked**:',
          renderTable(['Row', 'Earlier finding', 'Disposition', 'Reason', 'Reviewer'], earlier),
        ]),
    '**Sensitive code, as read**:',
    renderTableOrNone(['Row', 'Path', 'Read by the reviewer', 'Not yet reviewed by a person'], sensitive),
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

/** One table of the final findings, in the report's order, with the open questions on which each depends. */
function renderSummaryOfFindings({ report }: BlockContext): string {
  const hasQuestions = report.findings.some(({ questions }) => questions.length > 0);
  return renderTableOrNone(
    ['Item', 'Category', 'Severity', 'Location', ...(hasQuestions ? ['Open questions'] : [])],
    report.findings.map((finding) => [
      finding.id,
      formatCategory(finding),
      formatScoredSeverity(finding),
      formatLocation(finding.file, finding.startLine, finding.endLine),
      ...(hasQuestions ? [finding.questions.join(', ') || '—'] : []),
    ]),
  );
}

/** Each flow that a lens could not trace to its end, with the findings that depend on it and its disposition. */
function renderUntracedFlows({ report }: BlockContext): string {
  const rows = report.others
    .filter(({ type }) => type === 'untraced-flow')
    .map((row) => [row.id, row.subject, row.detail ?? '—', row.disposition, row.reason, row.reviewer]);
  return renderTableOrNone(['Row', 'Where the trace stopped', 'Findings', 'Disposition', 'Reason', 'Reviewer'], rows);
}

// endregion | Helpers

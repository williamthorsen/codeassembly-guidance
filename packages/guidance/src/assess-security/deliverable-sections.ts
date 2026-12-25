/** The HTML of each section of a security review's deliverable, keyed by the template block that places it. */
import { escapeHtml } from '../lib/escape-html.ts';
import { renderMarkdown } from '../lib/render-markdown.ts';
import {
  indexNames,
  renderDetailedFindings,
  renderFindingList,
  renderSummaryOfFindings,
  renderThemes,
} from './deliverable-findings.ts';
import {
  type Fact,
  fact,
  NO_VALUE,
  NONE,
  renderBadge,
  renderFacts,
  renderList,
  renderMatrix,
  renderPaths,
  renderSection,
  renderTable,
  type SectionContext,
} from './deliverable-markup.ts';
import { SEVERITIES, severityOf } from './input-schemas.ts';
import { endSentence } from './report-format.ts';
import type { ReportLimit } from './report-limitations.ts';
import type { ReportBlock } from './report-template.ts';

/**
 * The renderer of each block that the deliverable shows. A block without an entry, such as the appendices of queue
 * items, never appears in the deliverable.
 */
export const SECTION_RENDERERS: Readonly<Partial<Record<ReportBlock, (context: SectionContext) => string>>> = {
  'detailed-findings': renderDetailedFindings,
  'executive-summary': renderExecutiveSummary,
  header: renderCover,
  limitations: renderLimits,
  recommendations: renderRecommendations,
  'risk-matrix': renderRiskMatrix,
  'scope-and-method': renderScopeAndMethod,
  'severity-scale': renderSeverityScale,
  'summary-of-findings': renderSummaryOfFindings,
  themes: renderThemes,
};

// region | Helpers

/**
 * The cover: a marking for a preliminary list or a rehearsal, the title, the system, the document's facts, and the
 * document-control table.
 */
function renderCover({ report, document }: SectionContext): string {
  const marking = report.deliverable
    ? report.template.variant === 'interim'
      ? 'Preliminary findings, delivered before a retest'
      : ''
    : 'Rehearsal: not deliverable';
  const facts: Fact[] = [
    ['Classification', escapeHtml(document.classification)],
    ...(document.client === null ? [] : [fact('Client', escapeHtml(document.client))]),
    ['System', escapeHtml(document.system)],
    ['Reviewed commit', `<code>${escapeHtml(report.commit)}</code>`],
    ['Prepared by', escapeHtml(document.preparedBy)],
    ['Date', escapeHtml(document.date)],
    ['Version', escapeHtml(document.version)],
  ];
  return [
    '<section class="cover" id="cover">',
    marking === '' ? '' : `<p class="marking">${marking}</p>`,
    '<h1>Security review report</h1>',
    `<p class="system">${escapeHtml(document.system)}</p>`,
    renderFacts(facts),
    '<h2>Document control</h2>',
    renderTable(
      ['Version', 'Date', 'Author', 'Change'],
      document.history.map(({ version, date, author, change }) => [version, date, author, change].map(escapeHtml)),
    ),
    '</section>',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/** The overall risk, the count of findings of each severity, and the summary. */
function renderExecutiveSummary({ report }: SectionContext): string {
  const { overallRisk, text } = report.summary;
  const risk = overallRisk === 'none' ? 'None' : renderBadge(overallRisk);
  const counts = SEVERITIES.map((severity) => [
    renderBadge(severity),
    String(report.findings.filter((finding) => finding.severity === severity).length),
  ]);
  return renderSection(
    'executive-summary',
    'Executive summary',
    [
      `<p><strong>Overall risk</strong>: ${risk}</p>`,
      renderMarkdown(text),
      renderTable(['Severity', 'Findings'], counts, new Set([1])),
    ].join('\n'),
  );
}

/**
 * The limits of the review: each tool not run, each test not run or other limit, grouped by the area that it
 * concerns, each open question with its findings and its effect, the rating rule, and each question for the client.
 */
function renderLimits({ report }: SectionContext): string {
  const { tools, other, clientQuestions } = report.limitations;
  const nameOf = indexNames(report);
  const areas = [...new Set(other.map(({ area }) => area))];
  const limits =
    other.length === 0
      ? [NONE]
      : areas.flatMap((area) => [
          ...(area === undefined ? [] : [`<p><strong>${escapeHtml(area)}</strong></p>`]),
          renderLimitTable(
            other.filter((limit) => limit.area === area),
            nameOf,
          ),
        ]);
  const questions =
    report.questions.length === 0
      ? NONE
      : `<ol>\n${report.questions
          .map(
            ({ question, findings, effect }) =>
              `<li>${escapeHtml(question)}<br><strong>Findings</strong>: ${findings
                .map((id) => escapeHtml(nameOf.get(id) ?? id))
                .join('; ')}<br><strong>Effect</strong>: ${escapeHtml(effect)}</li>`,
          )
          .join('\n')}\n</ol>`;
  return renderSection(
    'limitations',
    'Limits of the review',
    [
      '<h4>Tools not run</h4>',
      tools.length === 0
        ? NONE
        : renderTable(
            ['Tool', 'Reason', 'Engagement term'],
            tools.map(({ name, status, reason, term }) =>
              [`${name} (${status.replaceAll('-', ' ')})`, reason ?? 'Not recorded', term ?? NO_VALUE].map(escapeHtml),
            ),
          ),
      '<h4>Tests not run and other limits</h4>',
      ...limits,
      '<h4>Open questions</h4>',
      questions,
      report.ratingRule === null ? '' : `<p><strong>Rating rule</strong>: ${escapeHtml(report.ratingRule)}</p>`,
      ...(clientQuestions.length === 0
        ? []
        : [
            '<h4>Questions for the client</h4>',
            renderList(
              clientQuestions.map(
                ({ subject, question }) => `<strong>${escapeHtml(subject)}</strong>: ${escapeHtml(question)}`,
              ),
            ),
          ]),
    ]
      .filter((line) => line !== '')
      .join('\n'),
    3,
  );
}

/** Renders one table of limits, with the client-facing columns once any limit states them. */
function renderLimitTable(limits: readonly ReportLimit[], nameOf: ReadonlyMap<string, string>): string {
  const detailed = limits.some(({ findings, answeredBy }) => findings !== undefined || answeredBy !== undefined);
  return renderTable(
    ['Limit', 'Reason', ...(detailed ? ['Findings that depend on it', 'Who can answer it'] : []), 'Engagement term'],
    limits.map(({ subject, reason, findings, answeredBy, term }) => [
      escapeHtml(subject),
      escapeHtml(reason),
      ...(detailed ? [renderFindingList(findings, nameOf), escapeHtml(answeredBy ?? NO_VALUE)] : []),
      escapeHtml(term ?? NO_VALUE),
    ]),
  );
}

/** What to fix first, in order, and the further work that would cover what the review did not. */
function renderRecommendations({ report }: SectionContext): string {
  const { first, furtherWork } = report.recommendations;
  return renderSection(
    'recommendations',
    'Recommendations',
    [
      '<h3>Fix first</h3>',
      first.length === 0 ? NONE : renderList(first.map(escapeHtml), true),
      '<h3>Further work</h3>',
      furtherWork.length === 0 ? NONE : renderList(furtherWork.map(escapeHtml)),
    ].join('\n'),
  );
}

/** The severity grid with the ID of each finding in the cell of its likelihood and impact. */
function renderRiskMatrix({ report }: SectionContext): string {
  return renderSection(
    'risk-matrix',
    'Risk matrix',
    renderMatrix(
      (likelihood, impact) => report.matrix[`${likelihood}x${impact}`].map(escapeHtml).join(', ') || NO_VALUE,
    ),
    3,
  );
}

/**
 * The commit, the scope and its exclusions, each standard with its edition and the entries applied, each tool with its
 * version and status, the depth of the review, and how many files were read, with each group of unread files and why
 * it went unread.
 */
function renderScopeAndMethod({ report }: SectionContext): string {
  const { scope, exclude, lenses, tools } = report.scope;
  const { depth, reason } = report.readingDepth;
  const { counts, groups } = report.coverage;
  const standards = lenses.map(({ standard, edition, categories, passing }) => {
    const applied = categories === null ? 'every entry' : `entries ${categories.join(', ')}`;
    const seen = passing.length === 0 ? '' : `, and ${passing.join(', ')} when seen in passing`;
    return escapeHtml(`${standard}, edition ${edition}: ${applied}${seen}`);
  });
  const unread = groups.map(
    ({ directory, count, unreadReason }) =>
      `<code>${escapeHtml(directory)}</code>, ${count} unread ${count === 1 ? 'file' : 'files'}: ${escapeHtml(endSentence(unreadReason))}`,
  );
  const facts: Fact[] = [
    ['Reviewed commit', `<code>${escapeHtml(report.commit)}</code>`],
    ['Scope', renderPaths(scope)],
    ['Excluded', renderPaths(exclude)],
    ['Standards applied', standards.length === 0 ? 'None' : renderList(standards)],
    [
      'Automated tools',
      tools.length === 0
        ? 'None'
        : renderList(
            tools.map(({ name, version, status }) =>
              escapeHtml(`${name}${version === null ? '' : ` ${version}`}: ${status.replaceAll('-', ' ')}`),
            ),
          ),
    ],
    [
      'Depth of review',
      depth === 'risk-based'
        ? `Risk-based: ${escapeHtml(endSentence(reason ?? 'the reason was not recorded'))}`
        : 'Full.',
    ],
    [
      'Files read',
      `${counts.filesRead} of ${counts.readableFiles} readable files.${unread.length === 0 ? '' : renderList(unread)}`,
    ],
  ];
  return renderSection('scope-and-method', 'Scope and method', renderFacts(facts), 3);
}

/** The severity grid, with the severity of each cell, then the brief's likelihood and impact definitions. */
function renderSeverityScale({ severityDefinitions }: SectionContext): string {
  return renderSection(
    'severity-scale',
    'Severity scale',
    [
      '<p>Severity is likelihood multiplied by impact.</p>',
      renderMatrix((likelihood, impact) => renderBadge(severityOf(likelihood, impact))),
      renderMarkdown(severityDefinitions),
    ].join('\n'),
    3,
  );
}

// endregion | Helpers

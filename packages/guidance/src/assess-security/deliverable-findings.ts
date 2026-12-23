/**
 * The sections of a security review's deliverable that state its findings: the themes, the summary table, and the
 * cards.
 */
import { escapeHtml } from '../lib/escape-html.ts';
import {
  capitalize,
  type Fact,
  formatScores,
  NO_VALUE,
  NONE,
  renderBadge,
  renderFacts,
  renderLabelled,
  renderList,
  renderSection,
  renderTable,
  type SectionContext,
} from './deliverable-markup.ts';
import { listLocations } from './locations.ts';
import { formatLocation } from './markdown.ts';
import type { ScoredSeverity } from './queue-schemas.ts';
import type { ReportResult } from './report.ts';
import type { ReportFinding } from './report-finding.ts';
import {
  endSentence,
  formatAcceptance,
  formatCategory,
  formatEntry,
  formatResolvedStatus,
  formatStatus,
  toLocated,
} from './report-format.ts';
import type { FindingOrigin, ResolvedFinding } from './report-retest.ts';

/** Maps each finding's ID to the ID and title under which the deliverable names it. */
export function indexNames(report: ReportResult): Map<string, string> {
  return new Map([...report.findings, ...report.resolved].map((finding) => [finding.id, nameFinding(finding)]));
}

/**
 * The finding cards, grouped by label in the report's order; then, in a retest, a card for each finding that the run
 * resolved, with the reviewer's reason.
 */
export function renderDetailedFindings({ report }: SectionContext): string {
  const resolved = report.resolved.filter(({ setByThisRun }) => setByThisRun);
  const labels = [...new Set(report.findings.map(({ label }) => label))];
  const groups = labels.map((label) =>
    [
      `<h3>${escapeHtml(label)}</h3>`,
      ...report.findings.filter((finding) => finding.label === label).map((finding) => renderCard(finding, report)),
    ].join('\n'),
  );
  const resolvedGroup =
    resolved.length === 0
      ? []
      : [['<h3>Resolved in this retest</h3>', ...resolved.map((finding) => renderResolvedCard(finding))].join('\n')];
  const body = [...groups, ...resolvedGroup];
  return renderSection('detailed-findings', 'Detailed findings', body.length === 0 ? NONE : body.join('\n'));
}

/** Renders the names of the findings as a list, or a dash when there are none. */
export function renderFindingList(ids: readonly string[] | undefined, nameOf: ReadonlyMap<string, string>): string {
  if (ids === undefined || ids.length === 0) return NO_VALUE;
  return renderList(ids.map((id) => escapeHtml(nameOf.get(id) ?? id)));
}

/**
 * One table of the findings, in the report's order, with the open questions on which each depends. In a retest, the
 * table also states each finding's status and its earlier and current severity, and lists every resolved finding
 * after the findings that count as current risk.
 */
export function renderSummaryOfFindings({ report }: SectionContext): string {
  const hasQuestions = report.findings.some(({ questions }) => questions.length > 0);
  const isRetest = report.resolved.length > 0 || report.findings.some(({ followUp }) => followUp !== null);
  const numberOf = indexQuestions(report);
  const rows = [
    ...report.findings.map((finding) => [
      escapeHtml(nameFinding(finding)),
      escapeHtml(formatCategory(finding)),
      ...(isRetest ? [escapeHtml(capitalize(formatStatus(finding) ?? NO_VALUE))] : []),
      renderSeverityCell(finding, finding.followUp?.earlierSeverity ?? null, isRetest),
      finding.followUp?.status === 'not-retested'
        ? renderOrigin(finding.followUp.origin)
        : `<code>${escapeHtml(formatLocation(finding.file, finding.startLine, finding.endLine))}</code>${
            finding.locations.length > 1 ? ` (+${finding.locations.length - 1})` : ''
          }`,
      ...(hasQuestions
        ? [finding.questions.map((id) => `Question ${numberOf.get(id) ?? NO_VALUE}`).join(', ') || NO_VALUE]
        : []),
    ]),
    ...report.resolved.map((finding) => [
      escapeHtml(nameFinding(finding)),
      escapeHtml(formatCategory(finding)),
      escapeHtml(capitalize(formatResolvedStatus(finding))),
      renderSeverityCell(null, finding.earlierSeverity, true),
      renderOrigin(finding.origin),
      ...(hasQuestions ? [NO_VALUE] : []),
    ]),
  ];
  const header = [
    'Finding',
    'Category',
    ...(isRetest ? ['Status'] : []),
    'Severity',
    'Location',
    ...(hasQuestions ? ['Open questions'] : []),
  ];
  return renderSection(
    'summary-of-findings',
    'Summary of findings',
    rows.length === 0 ? NONE : renderTable(header, rows),
  );
}

/**
 * Each theme, numbered by its position: its root cause, the highest severity of its findings, the findings that it
 * explains, and the fix that resolves them together.
 */
export function renderThemes({ report }: SectionContext): string {
  const nameOf = indexNames(report);
  const themes = report.themes.map(({ rootCause, severity, findings, fix }, index) =>
    [
      '<div class="theme">',
      `<h3>Theme ${index + 1}: ${escapeHtml(rootCause)}</h3>`,
      `<p><strong>Highest severity</strong>: ${renderBadge(severity)}</p>`,
      '<p><strong>Findings</strong></p>',
      renderFindingList(findings, nameOf),
      `<p><strong>Fix</strong>: ${escapeHtml(endSentence(fix))}</p>`,
      '</div>',
    ].join('\n'),
  );
  return renderSection('themes', 'Themes', themes.length === 0 ? NONE : themes.join('\n'));
}

// region | Helpers

/** Maps each open question's ID to its number in the deliverable, which is its position among the questions. */
function indexQuestions(report: ReportResult): Map<string, number> {
  return new Map(report.questions.map(({ id }, index) => [id, index + 1]));
}

/** Returns the distinct values of one field of a finding's sources, one per paragraph, without naming the sources. */
function joinSourceField(finding: ReportFinding, field: 'attackPath' | 'fix'): string {
  return [...new Set(finding.sources.map((source) => source[field]))].join('\n\n');
}

/**
 * Lists the facts of a finding's metadata block: its severity, category, weakness, locations, and theme, the open
 * questions on which it depends, and, in a retest, its status, earlier severity, and risk acceptance.
 */
function listCardFacts(finding: ReportFinding, report: ReportResult): Fact[] {
  const { followUp, text } = finding;
  const retested = followUp?.status !== 'not-retested';
  const theme = report.themes.find(({ findings }) => findings.includes(finding.id));
  const numberOf = indexQuestions(report);
  const facts: Fact[] = [];
  if (followUp !== null) facts.push(['Status', escapeHtml(capitalize(formatStatus(finding) ?? ''))]);
  facts.push(['Severity', `${renderBadge(finding.severity)} ${formatScores(finding)}`]);
  if (followUp !== null) facts.push(['Earlier severity', renderEarlierSeverity(followUp.earlierSeverity)]);
  if (followUp !== null && followUp.acceptance !== null) {
    facts.push(['Risk acceptance', escapeHtml(capitalize(formatAcceptance(followUp.acceptance, finding)))]);
  }
  facts.push(['Category', escapeHtml(formatCategory(finding))]);
  if (text?.weakness !== undefined) facts.push(['Weakness', renderWeakness(text.weakness)]);
  if (retested) facts.push([finding.locations.length > 1 ? 'Locations' : 'Location', renderLocations(finding)]);
  if (followUp !== null && !followUp.observedByLens) {
    facts.push(['Location in the earlier review', renderOrigin(followUp.origin, true)]);
  }
  if (theme !== undefined) facts.push(['Theme', escapeHtml(theme.rootCause)]);
  if (finding.questions.length > 0) {
    facts.push(['Depends on', finding.questions.map((id) => `Question ${numberOf.get(id) ?? NO_VALUE}`).join(', ')]);
  }
  return facts;
}

/** Names a finding by its ID and its approved title, or by its ID and its entry without one. */
function nameFinding(finding: Pick<ReportFinding, 'entry' | 'entryName' | 'id' | 'text'>): string {
  return `${finding.id}: ${finding.text?.title ?? formatEntry(finding)}`;
}

/**
 * Renders a finding's card: its metadata block, a note on a finding that this retest did not observe or retest, its
 * rating condition, and its description, attack path, and suggested fix.
 */
function renderCard(finding: ReportFinding, report: ReportResult): string {
  const { text } = finding;
  return [
    '<article class="card">',
    `<h4>${escapeHtml(nameFinding(finding))}</h4>`,
    renderFacts(listCardFacts(finding, report)),
    renderUnobservedNote(finding),
    finding.condition === null
      ? ''
      : `<p><strong>Rating condition</strong>: ${escapeHtml(endSentence(finding.condition))}</p>`,
    renderLabelled('Description', text?.description ?? finding.flaw),
    renderLabelled('Attack path', text?.attackPath ?? joinSourceField(finding, 'attackPath')),
    renderLabelled('Suggested fix', text?.fix ?? joinSourceField(finding, 'fix')),
    '</article>',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/** Renders the last severity that a finding had in an earlier review, in words, or a dash for a new finding. */
function renderEarlierSeverity(earlier: ScoredSeverity | null): string {
  return earlier === null ? NO_VALUE : `${renderBadge(earlier.severity)} ${formatScores(earlier)}`;
}

/** Renders every location of a finding as code, one per line. */
function renderLocations(finding: ReportFinding): string {
  return listLocations(toLocated(finding))
    .map(({ file, startLine, endLine }) => `<code>${escapeHtml(formatLocation(file, startLine, endLine))}</code>`)
    .join('<br>');
}

/**
 * Renders where a finding was reported in an earlier review: its primary location, or every location when `every` is
 * set, and the short SHA of that review's commit.
 */
function renderOrigin(origin: FindingOrigin, every = false): string {
  const locations = every ? listLocations(origin) : [origin];
  const places = locations
    .map(({ file, startLine, endLine }) => `<code>${escapeHtml(formatLocation(file, startLine, endLine))}</code>`)
    .join('<br>');
  return `${places} at commit <code>${escapeHtml(origin.commit.slice(0, SHORT_SHA_LENGTH))}</code>`;
}

/** Renders the card of a finding that the run resolved: its status, its earlier severity, and the reason. */
function renderResolvedCard(finding: ResolvedFinding): string {
  return [
    '<article class="card">',
    `<h4>${escapeHtml(nameFinding(finding))}</h4>`,
    renderFacts([
      ['Status', escapeHtml(capitalize(formatResolvedStatus(finding)))],
      ['Earlier severity', renderEarlierSeverity(finding.earlierSeverity)],
      ['Category', escapeHtml(formatCategory(finding))],
      ['Location in the earlier review', renderOrigin(finding.origin, true)],
    ]),
    renderLabelled('Description', finding.text?.description ?? finding.flaw),
    renderLabelled("Reviewer's reason", finding.reason),
    '</article>',
  ].join('\n');
}

/**
 * Renders a severity cell of the summary table: in a first review, the severity with its likelihood and impact in
 * words; in a retest, the earlier severity, an arrow, and the current one, with a dash for a side that the finding
 * does not have.
 */
function renderSeverityCell(current: ReportFinding | null, earlier: ScoredSeverity | null, isRetest: boolean): string {
  const now =
    current === null
      ? NO_VALUE
      : `${renderBadge(current.severity)}<br><span class="secondary">${formatScores(current)}</span>`;
  if (!isRetest) return now;
  return `${earlier === null ? NO_VALUE : renderBadge(earlier.severity)} → ${now}`;
}

/** Renders the note of a finding that a retest did not observe again or did not retest, or an empty string. */
function renderUnobservedNote({ followUp }: ReportFinding): string {
  if (followUp === null || followUp.observedByLens) return '';
  return followUp.status === 'not-retested'
    ? `<p><strong>Not retested</strong>: ${escapeHtml(endSentence(followUp.reason ?? 'The reason was not recorded'))} The description, the attack path, and the fix are those of the earlier review.</p>`
    : '<p><strong>Not observed again</strong>: This retest did not find the flaw again by itself. The reviewer confirmed it against the current code.</p>';
}

/** Renders a finding's weakness as its CWE ID and name, linked to the CWE's definition. */
function renderWeakness({ cwe, name }: { cwe: string; name: string }): string {
  const number = cwe.slice('CWE-'.length);
  return `<a href="https://cwe.mitre.org/data/definitions/${escapeHtml(number)}.html">${escapeHtml(cwe)}</a>: ${escapeHtml(name)}`;
}

/** How many characters of a commit's SHA a location in an earlier review cites. */
const SHORT_SHA_LENGTH = 12;

// endregion | Helpers

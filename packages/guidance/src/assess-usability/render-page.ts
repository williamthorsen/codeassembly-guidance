import { escapeHtml } from '../lib/escape-html.ts';
import { type FindingView, OUTCOMES, type ReportView, STAGES, STATUSES } from './model.ts';
import {
  formatDate,
  labelOf,
  renderDefinitions,
  renderDisposition,
  renderEffectTag,
  renderIcon,
  renderLinks,
  renderOutcomeTag,
  renderPaths,
  renderReference,
  renderSection,
  renderSelect,
  renderSolutionHistory,
  renderStatusTag,
  renderTable,
  renderText,
  renderToggle,
} from './page-markup.ts';
import { PAGE_SCRIPT } from './page-script.ts';
import { DETAILED_PAGE_STYLES } from './page-styles.ts';

/**
 * Renders the detailed report page for one view as one self-contained HTML document: every section as static markup,
 * the view embedded as JSON, and the script that filters, regroups, and copies. A section whose list is empty is
 * omitted, and so is every status column, control, and stat before triage.
 */
export function renderReportPage(view: ReportView): string {
  const triaged = view.stage !== 'assessed';
  const sections = [
    renderHeader(view),
    renderSummary(view, triaged),
    view.findings.length > 0 ? renderFindings(view, triaged) : '',
    view.groupings.length > 0 ? renderGroupings(view, triaged) : '',
    view.useCases.length > 0 ? renderUseCases(view) : '',
    view.ideas.length > 0 ? renderIdeas(view, triaged) : '',
    renderNotes(view),
  ].filter((section) => section !== '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(view.title)}</title>
<style>
${DETAILED_PAGE_STYLES}
</style>
</head>
<body class="ur-root">
<main id="report">
${sections.join('\n')}
</main>
<script type="application/json" id="report-data">${embedJson(view)}</script>
<script>
${PAGE_SCRIPT}</script>
</body>
</html>
`;
}

// region | Helpers

/** Serializes the view for a JSON script element, escaping `<` so that the data cannot close the element. */
function embedJson(view: ReportView): string {
  return JSON.stringify(view).replaceAll('<', String.raw`\u003c`);
}

/** Renders one finding's row, with its detail behind a `<details>` element. */
function renderFindingRow(view: ReportView, finding: FindingView, triaged: boolean): string {
  const grouping = view.groupings.find((entry) => entry.id === finding.grouping);
  const useCases = view.useCases.filter((useCase) => finding.useCases.includes(useCase.id));
  const details = [
    ['Where', renderText(finding.where)],
    ['Observed', renderText(finding.observed)],
    ['Expected', renderText(finding.expected)],
    ['Kind', escapeHtml(labelOf(view.vocabulary.kinds, finding.kind))],
    [
      'Use cases',
      useCases.length > 0
        ? `<ul class="ur-paths">${useCases.map((useCase) => `<li>${escapeHtml(`${useCase.id}: ${useCase.title}`)}</li>`).join('')}</ul>`
        : 'None: reported outside the lenses',
    ],
    ['Evidence', finding.evidence.length > 0 ? renderPaths(finding.evidence) : 'Not saved'],
    ...(grouping !== undefined && grouping.solutions.length > 0
      ? [['Solution', renderSolutionHistory(view, grouping)] as const]
      : []),
  ] as const;
  const attributes = [
    `id="${escapeHtml(finding.id)}"`,
    `data-effect="${escapeHtml(finding.effect)}"`,
    `data-status="${finding.status}"`,
    `data-grouping="${escapeHtml(finding.grouping ?? '')}"`,
    `data-area="${escapeHtml(finding.area)}"`,
    `data-lenses="${escapeHtml(finding.lenses.join(' '))}"`,
    `data-kind="${escapeHtml(finding.kind)}"`,
  ].join(' ');
  const cells = [
    `<th scope="row">${escapeHtml(finding.id)}</th>`,
    `<td>${renderEffectTag(view, finding.effect)}</td>`,
    `<td class="finding"><details><summary>${renderText(finding.title)}</summary>${renderDefinitions(details, 'ur-definitions ur-blocks')}</details></td>`,
    `<td class="num">${finding.reach}</td>`,
    `<td class="ids nowrap">${escapeHtml(finding.sources.join(', '))}</td>`,
    `<td class="ids">${grouping === undefined ? '' : renderLinks([grouping.id])}</td>`,
    triaged ? `<td>${renderStatusTag(finding.status)}</td>` : '',
  ].join('');
  return `<tr ${attributes}>${cells}</tr>`;
}

/** Renders the ranked findings: the toolbar, the legend, and the table. */
function renderFindings(view: ReportView, triaged: boolean): string {
  const { effects, kinds } = view.vocabulary;
  const filters = [
    renderToggle('effect-all', 'ur-button', `All ${view.counts.findings}`, true, 'all'),
    ...effects.map((effect) =>
      renderToggle(
        `effect-${effect.id}`,
        `ur-button ur-filter ur-filter-${effect.id}`,
        `${effect.label} ${view.counts.byEffect[effect.id]}`,
        false,
        effect.id,
      ),
    ),
  ].join('');
  const statusOptions = [
    { id: 'all', label: 'Any' },
    ...STATUSES.filter((status) => view.counts.byStatus[status.id] > 0),
  ];
  const groupOptions = [
    { id: 'rank', label: 'Nothing (ranked list)' },
    { id: 'grouping', label: 'Grouping' },
    { id: 'area', label: 'Product area' },
    { id: 'lens', label: 'Lens' },
    { id: 'kind', label: 'Kind' },
    ...(triaged ? [{ id: 'status', label: 'Status' }] : []),
  ];
  const toolbar = `<div class="toolbar">
<div class="ur-control" role="group" aria-label="Show findings by effect">${filters}</div>
${triaged ? renderSelect('status-filter', 'Status', statusOptions) : ''}
${renderSelect('group-by', 'Group by', groupOptions)}
<button type="button" class="ur-button" id="expand-all">Expand all findings</button>
<div class="end"><span class="ur-muted" role="status" id="shown-count">${view.findings.length} of ${view.counts.findings} shown</span><button type="button" class="ur-button" id="legend-toggle" aria-expanded="false" aria-controls="legend" aria-pressed="false">${renderIcon('legend')}Legend</button></div>
</div>`;

  const legendParts = [
    `<div><h3>Effect on the user</h3>${renderDefinitions(
      effects.map((effect) => [renderEffectTag(view, effect.id), renderText(effect.definition)]),
      'ur-definitions ur-legend',
    )}<p class="ur-muted">Findings are ranked by effect, then by reach.</p></div>`,
    `<div><h3>Reach</h3><p class="ur-muted">${renderText(view.vocabulary.reach)}</p></div>`,
    `<div><h3>Kind</h3>${renderDefinitions(kinds.map((kind) => [escapeHtml(kind.label), renderText(kind.definition)]))}</div>`,
    triaged
      ? `<div><h3>Status</h3>${renderDefinitions(
          STATUSES.map((status) => [renderStatusTag(status.id), escapeHtml(status.definition)]),
          'ur-definitions ur-legend',
        )}</div>`
      : '',
  ].join('');

  const columns = ['ID', 'Effect', 'Finding', 'Reach', 'Sources', 'Grouping', ...(triaged ? ['Status'] : [])];
  const head = columns
    .map((column) => `<th scope="col"${column === 'Reach' ? ' class="num"' : ''}>${column}</th>`)
    .join('');
  const rows = view.findings.map((finding) => renderFindingRow(view, finding, triaged)).join('\n');

  return `<section aria-labelledby="findings">
<h2 id="findings">Ranked findings</h2>
${toolbar}
<div class="findings-layout">
<aside class="legend" id="legend" aria-label="Legend" hidden>${legendParts}</aside>
<div class="findings-main">
<p class="ur-muted" id="no-findings" hidden>No finding matches these filters.</p>
<div class="wrap" id="findings-wrap" tabindex="0" role="region" aria-labelledby="findings">
<table class="findings" data-columns="${columns.length}"><thead><tr>${head}</tr></thead>
<tbody>
${rows}
</tbody></table>
</div>
</div>
</div>
</section>`;
}

/** Renders the groupings table, with their dispositions, solutions, and statuses from triage on. */
function renderGroupings(view: ReportView, triaged: boolean): string {
  const columns = ['ID', 'Grouping', 'Findings', ...(triaged ? ['Disposition', 'Latest solution', 'Status'] : [])];
  const rows = view.groupings.map((grouping) => {
    const solution =
      grouping.solution === null
        ? '<span class="ur-muted">None yet</span>'
        : `<div class="cell-stack"><span>${renderText(grouping.solution.text)}</span>${grouping.solution.files === undefined ? '' : renderPaths(grouping.solution.files)}</div>`;
    const cells = [
      `<th scope="row">${escapeHtml(grouping.id)}</th>`,
      `<td>${renderText(grouping.title)}</td>`,
      `<td class="ids">${renderLinks(grouping.findings)}</td>`,
      ...(triaged
        ? [
            `<td>${renderDisposition(view, grouping.disposition)}</td>`,
            `<td>${solution}</td>`,
            `<td>${renderStatusTag(grouping.status)}</td>`,
          ]
        : []),
    ];
    return `<tr id="${escapeHtml(grouping.id)}">${cells.join('')}</tr>`;
  });
  return renderSection(
    'groupings',
    triaged ? 'Groupings and solutions' : 'Proposed groupings',
    '<p class="ur-muted">Each grouping holds the findings that one change would fix.</p>',
    renderTable('groupings', columns, rows),
  );
}

/** Renders the header: the title, the copy button, and the report's metadata. */
function renderHeader(view: ReportView): string {
  const { subject } = view;
  const items = [
    ['Product', escapeHtml(subject.product)],
    ['Assessed', escapeHtml(`${formatDate(subject.assessedOn)}, in a ${subject.medium}`)],
    ['Target', renderText(subject.target)],
    ['Commit', `<code>${escapeHtml(subject.commit)}</code>`],
    ['Ticket', renderReference(view, subject.ticket, 'issues')],
    ['Stage', escapeHtml(labelOf(STAGES, view.stage))],
    ['Evidence paths start at', `<code>${escapeHtml(subject.evidenceRoot)}</code>`],
  ];
  const meta = items.map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join('');
  return `<header>
<div class="head-row"><h1>${escapeHtml(view.title)}</h1><button type="button" class="ur-button" id="copy-data">${renderIcon('copy')}Copy report as JSON</button><span class="ur-muted" role="status" id="copy-status"></span></div>
<dl class="meta">${meta}</dl>
</header>`;
}

/** Renders the ideas table, with each idea's disposition from triage on. */
function renderIdeas(view: ReportView, triaged: boolean): string {
  const rows = view.ideas.map((idea) => {
    const cells = [
      `<th scope="row">${escapeHtml(idea.id)}</th>`,
      `<td>${renderText(idea.text)}</td>`,
      `<td class="nowrap">${escapeHtml(view.lenses.find((lens) => lens.id === idea.lens)?.name ?? idea.lens)}</td>`,
      `<td class="ids nowrap">${renderLinks(idea.relates)}</td>`,
      triaged ? `<td>${renderDisposition(view, idea.disposition)}</td>` : '',
    ];
    return `<tr id="${escapeHtml(idea.id)}">${cells.join('')}</tr>`;
  });
  return renderSection(
    'ideas',
    'Ideas',
    '<p class="ur-muted">Suggestions from the lenses. An idea is not a finding.</p>',
    renderTable('ideas', ['ID', 'Idea', 'Lens', 'Relates to', ...(triaged ? ['Disposition'] : [])], rows),
  );
}

/** Renders the unknowns and the method side by side, omitting the unknowns when the report has none. */
function renderNotes(view: ReportView): string {
  const unknowns =
    view.unknowns.length > 0
      ? renderSection(
          'unknowns',
          'Unknowns',
          `<div class="box"><ul class="ur-list ur-flow">${view.unknowns.map((item) => `<li>${renderText(item)}</li>`).join('')}</ul></div>`,
        )
      : '';
  const method = renderSection(
    'method',
    'Method',
    `<div class="box"><p class="ur-flow">${renderText(view.method)}</p></div>`,
  );
  return `<div class="columns">\n${unknowns}${method}\n</div>`;
}

/** Renders one stat of the summary strip: a count, its label, and the tags that break it down. */
function renderStat(count: number, label: string, tags: readonly string[]): string {
  const breakdown = tags.length > 0 ? `<div class="tags">${tags.join('')}</div>` : '';
  return `<div class="stat"><div><strong>${count}</strong><span class="label">${label}</span></div>${breakdown}</div>`;
}

/** Renders the summary strip: the findings by effect, by status from triage on, the use cases, and the ideas. */
function renderSummary(view: ReportView, triaged: boolean): string {
  const { counts } = view;
  const stats = [
    renderStat(
      counts.findings,
      'findings',
      view.vocabulary.effects.map((effect) => renderEffectTag(view, effect.id, counts.byEffect[effect.id])),
    ),
    triaged
      ? renderStat(
          counts.findings - counts.byStatus.fixed,
          'findings not fixed yet',
          STATUSES.filter((status) => counts.byStatus[status.id] > 0).map((status) =>
            renderStatusTag(status.id, `${status.label} ${counts.byStatus[status.id]}`),
          ),
        )
      : '',
    renderStat(
      counts.useCases,
      'use cases exercised',
      OUTCOMES.filter((outcome) => counts.byOutcome[outcome.id] > 0).map((outcome) =>
        renderOutcomeTag(outcome.id, counts.byOutcome[outcome.id]),
      ),
    ),
    renderStat(counts.ideas, 'ideas', []),
  ];
  return `<section aria-label="Summary"><div class="stats">${stats.join('')}</div></section>`;
}

/** Renders the use cases table, with each use case's outcome and the findings reported in its flow. */
function renderUseCases(view: ReportView): string {
  const rows = view.useCases.map((useCase) => {
    const note = useCase.note === undefined ? '' : `<span class="ur-muted">${renderText(useCase.note)}</span>`;
    const cells = [
      `<th scope="row">${escapeHtml(useCase.id)}</th>`,
      `<td>${escapeHtml(view.lenses.find((lens) => lens.id === useCase.lens)?.name ?? useCase.lens)}</td>`,
      `<td>${renderText(useCase.title)}</td>`,
      `<td><div class="cell-stack">${renderOutcomeTag(useCase.outcome)}${note}</div></td>`,
      `<td class="ids">${renderLinks(useCase.findings)}</td>`,
    ];
    return `<tr>${cells.join('')}</tr>`;
  });
  return renderSection(
    'use-cases',
    'Use cases',
    renderTable('use-cases', ['ID', 'Lens', 'Use case', 'Outcome', 'Findings'], rows),
  );
}

// endregion | Helpers

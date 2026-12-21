import { escapeHtml } from '../lib/escape-html.ts';
import { CLIENT_PAGE_SCRIPT } from './client-page-script.ts';
import type { ClientChange, ClientFinding, ClientView } from './client-view.ts';
import { STATUSES } from './model.ts';
import {
  embedJson,
  formatDate,
  renderDefinitions,
  renderEffectTag,
  renderSection,
  renderStat,
  renderStatusTag,
  renderText,
  renderToggle,
} from './page-markup.ts';
import { CLIENT_PAGE_STYLES } from './page-styles.ts';

/**
 * Renders the client report page for one client view as one self-contained HTML document: every section as static
 * markup, the client view embedded as JSON, and the script that filters the findings by effect. Before triage, the
 * page omits every status. Its print form is the PDF that a client reads.
 */
export function renderClientPage(view: ClientView): string {
  const triaged = view.stage !== 'assessed';
  const unaddressed = view.findings.filter((finding) => finding.change === null);
  const sections = [
    renderHeader(view),
    renderSummary(view, triaged),
    view.findings.length > 0 ? renderFindings(view, triaged) : '',
    view.changes.length > 0 ? renderChanges(view, triaged) : '',
    unaddressed.length > 0
      ? renderSection(
          'unaddressed',
          'Findings without a change yet',
          `<div class="box"><ul class="found">${unaddressed.map((finding) => renderFoundItem(view, finding)).join('')}</ul></div>`,
        )
      : '',
    renderAbout(view),
  ].filter((section) => section !== '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(view.title)}</title>
<style>
${CLIENT_PAGE_STYLES}
</style>
</head>
<body class="ur-root">
<main id="report">
${sections.join('\n')}
</main>
<script type="application/json" id="report-data">${embedJson(view)}</script>
<script>
${CLIENT_PAGE_SCRIPT}</script>
</body>
</html>
`;
}

// region | Helpers

/** Lowercases the first letter of a sentence, so that it continues another. */
function lowerFirst(sentence: string): string {
  return sentence.charAt(0).toLowerCase() + sentence.slice(1);
}

/** Renders the reference matter: the effects, the scope and method, and the limits, each only when present. */
function renderAbout(view: ClientView): string {
  const effects = renderBlock(
    'effects',
    'Effect on the user',
    renderDefinitions(
      view.effects.map((effect) => [renderEffectTag(view.effects, effect.id), renderText(effect.definition)]),
      'ur-definitions ur-legend',
    ),
    `<p class="ur-muted">Findings are ranked by effect, then by reach. Reach is ${renderText(lowerFirst(view.reach))}</p>`,
  );
  const scope =
    view.scope === null
      ? ''
      : renderBlock(
          'scope',
          'Scope and method',
          ...view.scope.split('\n\n').map((paragraph) => `<p>${renderText(paragraph)}</p>`),
        );
  const limits =
    view.limits.length > 0
      ? renderBlock(
          'limits',
          'Limits',
          `<ul class="ur-list">${view.limits.map((limit) => `<li>${renderText(limit)}</li>`).join('')}</ul>`,
        )
      : '';
  return renderSection('about', 'About this assessment', `<div class="columns">${effects}${scope}${limits}</div>`);
}

/** Renders a box of the reference matter with its heading. */
function renderBlock(id: string, title: string, ...children: string[]): string {
  return `<div class="box stack" id="${id}"><h3>${title}</h3>${children.join('')}</div>`;
}

/** Renders one change's card: the findings that it addresses, then the change. */
function renderChangeCard(view: ClientView, change: ClientChange, triaged: boolean): string {
  const findings = view.findings.filter((finding) => finding.change === change.id);
  const done = change.status === 'prototyped' || change.status === 'fixed';
  const solution =
    change.solution === null ? '<p class="ur-muted">Not designed yet.</p>' : `<p>${renderText(change.solution)}</p>`;
  return `<article class="box change" id="${escapeHtml(change.id)}">
<div class="change-head"><h3>Change ${change.number}: ${renderText(change.title)}</h3>${triaged ? renderStatusTag(change.status) : ''}</div>
<div class="sides">
<div><h4>What was found (${findings.length})</h4><ul class="found">${findings.map((finding) => renderFoundItem(view, finding)).join('')}</ul></div>
<div><h4>${done ? 'What changed' : 'What will change'}</h4>${solution}</div>
</div>
</article>`;
}

/** Renders one card per change. */
function renderChanges(view: ClientView, triaged: boolean): string {
  const cards = view.changes.map((change) => renderChangeCard(view, change, triaged)).join('\n');
  return renderSection('changes', 'What was found, and what changed', `<div class="change-grid">\n${cards}\n</div>`);
}

/** Renders the findings table, with the effect filter that only the screen shows. */
function renderFindings(view: ClientView, triaged: boolean): string {
  const filters = [
    renderToggle('effect-all', 'ur-button', `All ${view.counts.findings}`, true, 'all'),
    ...view.effects.map((effect) =>
      renderToggle(
        `effect-${effect.id}`,
        `ur-button ur-filter ur-filter-${effect.id}`,
        `${effect.label} ${view.counts.byEffect[effect.id]}`,
        false,
        effect.id,
      ),
    ),
  ].join('');
  const toolbar = `<div class="toolbar screen-only">
<div class="ur-control" role="group" aria-label="Show findings by effect">${filters}</div>
<span class="ur-muted" role="status" id="shown-count">${view.findings.length} of ${view.counts.findings} shown</span>
<a class="end" href="#effects">What the effects mean</a>
</div>`;
  const columns = ['ID', 'Effect', 'Finding', 'Reach', 'Addressed by', ...(triaged ? ['Status'] : [])];
  const head = columns
    .map((column) => `<th scope="col"${column === 'Reach' ? ' class="num"' : ''}>${column}</th>`)
    .join('');
  const changesById = new Map(view.changes.map((change) => [change.id, change]));
  const rows = view.findings.map((finding) => {
    const change = finding.change === null ? undefined : changesById.get(finding.change);
    const cells = [
      `<th scope="row">${escapeHtml(finding.id)}</th>`,
      `<td>${renderEffectTag(view.effects, finding.effect)}</td>`,
      `<td>${renderText(finding.title)}</td>`,
      `<td class="num">${finding.reach}</td>`,
      `<td class="nowrap">${
        change === undefined
          ? '<span class="ur-muted">None yet</span>'
          : `<a href="#${escapeHtml(change.id)}">Change ${change.number}</a>`
      }</td>`,
      triaged ? `<td>${renderStatusTag(change?.status ?? 'open')}</td>` : '',
    ].join('');
    return `<tr data-effect="${escapeHtml(finding.effect)}">${cells}</tr>`;
  });
  return `<section aria-labelledby="findings">
<h2 id="findings">Findings at a glance</h2>
${toolbar}
<p class="ur-muted" id="no-findings" hidden>No finding has this effect.</p>
<div class="wrap" id="findings-wrap" tabindex="0" role="region" aria-label="Findings table">
<table><thead><tr>${head}</tr></thead>
<tbody>
${rows.join('\n')}
</tbody></table>
</div>
</section>`;
}

/** Renders one finding of a card or of the unaddressed list: its id, effect, and title, then what was found where. */
function renderFoundItem(view: ClientView, finding: ClientFinding): string {
  const detail = renderDefinitions(
    [
      ['Where', renderText(finding.where)],
      ['Observed', renderText(finding.observed)],
      ['Expected', renderText(finding.expected)],
    ],
    'ur-definitions ur-blocks',
  );
  return `<li><div class="found-head"><span class="id">${escapeHtml(finding.id)}</span>${renderEffectTag(view.effects, finding.effect)}<span>${renderText(finding.title)}</span></div>${detail}</li>`;
}

/** Renders the header: the title, the product, and when and in what the product was assessed. */
function renderHeader(view: ClientView): string {
  const { subject } = view;
  const meta = renderDefinitions(
    [
      ['Product', escapeHtml(subject.product)],
      ['Assessed', escapeHtml(`${formatDate(subject.assessedOn)}, in a ${subject.medium}`)],
    ],
    'meta',
  );
  return `<header>\n<h1>${escapeHtml(view.title)}</h1>\n${meta}\n</header>`;
}

/** Renders the summary: the client's summary text beside the counts of the findings and the changes. */
function renderSummary(view: ClientView, triaged: boolean): string {
  const { counts } = view;
  const stats = [
    renderStat(
      counts.findings,
      'findings',
      view.effects.map((effect) => renderEffectTag(view.effects, effect.id, counts.byEffect[effect.id])),
    ),
    renderStat(
      counts.changes,
      counts.changes === 1 ? 'change' : 'changes',
      triaged
        ? STATUSES.filter((status) => counts.changesByStatus[status.id] > 0).map((status) =>
            renderStatusTag(status.id, `${status.label} ${counts.changesByStatus[status.id]}`),
          )
        : [],
    ),
    renderStat(`${counts.addressed} of ${counts.findings}`, 'findings addressed by a change', []),
  ].join('');
  const text = view.summary === null ? '' : `<p>${renderText(view.summary)}</p>`;
  return renderSection('summary', 'Summary', `<div class="summary">${text}<div class="stats">${stats}</div></div>`);
}

// endregion | Helpers

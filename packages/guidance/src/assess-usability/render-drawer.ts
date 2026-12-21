import { escapeHtml } from '../lib/escape-html.ts';
import type { ClientChange, ClientFinding, ClientView } from './client-view.ts';
import {
  formatDate,
  renderDefinitions,
  renderEffectTag,
  renderIcon,
  renderStatusTag,
  renderText,
  renderToggle,
} from './page-markup.ts';

/**
 * Renders the markup of the prototype drawer's shadow root for one client view: the tab that opens the drawer, and
 * the drawer, hidden, with its controls, the effects legend, the list by change, and the list by finding. The
 * drawer's script shows, filters, and switches what this renders. Before triage, the markup omits every status.
 */
export function renderDrawerMarkup(view: ClientView): string {
  const triaged = view.stage !== 'assessed';
  const changesById = new Map(view.changes.map((change) => [change.id, change]));
  const unaddressed = view.findings.filter((finding) => finding.change === null);
  const changeCards = [
    ...view.changes.map((change) => renderChangeCard(view, change, triaged)),
    unaddressed.length > 0
      ? `<section class="card" data-unaddressed><div class="card-head"><h3>Findings without a change yet</h3></div>${renderFindingList(view, unaddressed)}</section>`
      : '',
  ].join('\n');
  const findingCards = view.findings
    .map((finding) =>
      renderFindingCard(view, finding, finding.change === null ? undefined : changesById.get(finding.change)),
    )
    .join('\n');
  const { subject } = view;
  return `<div class="ur-root">
<button type="button" class="ur-button opener" id="opener" aria-expanded="false" aria-controls="panel">Usability findings<span class="ur-tag">${view.counts.findings}</span></button>
<aside class="panel" id="panel" aria-label="Usability findings" hidden>
<header><div><h2>Usability findings</h2><span class="ur-muted">${escapeHtml(`${subject.product}, assessed ${formatDate(subject.assessedOn)}`)}</span></div><button type="button" class="ur-button icon-button" id="close" aria-label="Close usability findings">${renderIcon('close')}</button></header>
${renderControls(view)}
<div class="body">
<details class="legend" open><summary>Effect on the user</summary>${renderDefinitions(
    view.effects.map((effect) => [renderEffectTag(view.effects, effect.id), renderText(effect.definition)]),
    'ur-definitions ur-legend',
  )}</details>
<p class="ur-muted" id="marker-note" hidden><span class="number" aria-hidden="true">Change 1</span> A marker like this on the page shows where a change was made.</p>
<p class="ur-muted" id="no-findings" hidden>No finding has this effect.</p>
<div class="list" id="by-change">
${changeCards}
</div>
<div class="list" id="by-finding" hidden>
${findingCards}
</div>
</div>
</aside>
</div>`;
}

// region | Helpers

/** Renders one change's card: its title, the locate button, its status, its solution, and its findings. */
function renderChangeCard(view: ClientView, change: ClientChange, triaged: boolean): string {
  const findings = view.findings.filter((finding) => finding.change === change.id);
  const id = escapeHtml(change.id);
  const locate = `<button type="button" class="ur-button icon-button" data-locate="${id}" aria-label="Show change ${change.number} in the prototype" title="Show in the prototype" hidden>${renderIcon('target')}</button>`;
  return `<section class="card" id="change-${id}" data-change="${id}">
<div class="card-head"><h3>Change ${change.number}: ${renderText(change.title)}</h3>${locate}</div>
${triaged ? `<span data-status>${renderStatusTag(change.status)}</span>` : ''}${change.solution === null ? '' : `<p>${renderText(change.solution)}</p>`}
<span class="ur-label" data-count="${findings.length}">${renderCount(findings.length)}</span>
${renderFindingList(view, findings)}
</section>`;
}

/** Renders the "List by" switch and the effect filter. */
function renderControls(view: ClientView): string {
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
  return `<div class="controls">
<div class="ur-control" role="group" aria-label="List by"><span class="ur-label">List by</span>${renderViewButton('change', 'Change', true)}${renderViewButton('finding', 'Finding', false)}</div>
<div class="ur-control" role="group" aria-label="Show findings by effect">${filters}</div>
</div>`;
}

/** Renders the count of the findings that a change addresses. */
function renderCount(count: number): string {
  return `Addresses ${count} finding${count === 1 ? '' : 's'}`;
}

/** Renders one finding: its effect and title, opening to what was found, where, and what was expected. */
function renderFinding(view: ClientView, finding: ClientFinding): string {
  const head = `${renderEffectTag(view.effects, finding.effect)}<span class="title">${renderText(finding.title)}</span>`;
  const detail = renderDefinitions(
    [
      ['Where', renderText(finding.where)],
      ['Observed', renderText(finding.observed)],
      ['Expected', renderText(finding.expected)],
    ],
    'ur-definitions',
  );
  return `<details><summary>${head}</summary>${detail}</details>`;
}

/** Renders one finding's card for the list by finding, with the link to the change that addresses it. */
function renderFindingCard(view: ClientView, finding: ClientFinding, change: ClientChange | undefined): string {
  const target =
    change === undefined
      ? '<span class="ur-muted">No change addresses this finding yet.</span>'
      : `<a class="goto" href="#change-${escapeHtml(change.id)}" data-goto="${escapeHtml(change.id)}">Change ${change.number}: ${renderText(change.title)}</a>`;
  return `<section class="card" data-effect="${escapeHtml(finding.effect)}">${renderFindingList(view, [finding])}${target}</section>`;
}

/** Renders a list of findings, each marked with its effect for the filter. */
function renderFindingList(view: ClientView, findings: readonly ClientFinding[]): string {
  const items = findings.map(
    (finding) => `<li data-effect="${escapeHtml(finding.effect)}">${renderFinding(view, finding)}</li>`,
  );
  return `<ul class="findings">${items.join('')}</ul>`;
}

/** Renders a button of the "List by" switch. */
function renderViewButton(id: string, label: string, pressed: boolean): string {
  return `<button type="button" class="ur-button" id="view-${id}" data-view="${id}" aria-pressed="${String(pressed)}">${label}</button>`;
}

// endregion | Helpers

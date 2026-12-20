/**
 * The report page's client script. It reads the embedded view and acts on the server-rendered rows: It filters them by
 * effect and status, regroups them under group header rows, toggles the legend, expands and collapses the findings,
 * reveals the finding that the URL fragment names, and copies the view. It renders only group headers and the count.
 */
export const PAGE_SCRIPT = `(() => {
  'use strict';
  const view = JSON.parse(document.getElementById('report-data').textContent);
  const table = document.querySelector('table.findings');
  if (!table) return;
  const columns = Number(table.dataset.columns);
  const rows = new Map(Array.from(table.querySelectorAll('tbody tr[id]')).map((row) => [row.id, row]));
  const findings = new Map(view.findings.map((finding) => [finding.id, finding]));
  const byId = (entries, id) => entries.find((entry) => entry.id === id);
  const statusIds = ['open', 'planned', 'prototyped', 'fixed', 'deferred', 'declined'];
  const state = { effect: 'all', status: 'all', groupBy: 'rank' };

  const effectButtons = Array.from(document.querySelectorAll('button[data-effect]'));
  const statusFilter = document.getElementById('status-filter');
  const groupBy = document.getElementById('group-by');
  const expandAll = document.getElementById('expand-all');
  const shownCount = document.getElementById('shown-count');
  const legendToggle = document.getElementById('legend-toggle');
  const legend = document.getElementById('legend');
  const layout = document.querySelector('.findings-layout');
  const wrap = document.getElementById('findings-wrap');
  const noFindings = document.getElementById('no-findings');
  const copyButton = document.getElementById('copy-data');
  const copyStatus = document.getElementById('copy-status');

  // Each way to group the findings: the key of a finding, the order of the keys when the report defines one, and the
  // header of a group. Without an order, the groups follow the rank of their first finding.
  const groupings = {
    grouping: {
      key: (finding) => finding.grouping || 'none',
      name: (key) => (key === 'none' ? 'Not in a grouping' : key + ': ' + byId(view.groupings, key).title),
    },
    area: { key: (finding) => finding.area, name: (key) => key },
    lens: {
      key: (finding) => (finding.lenses.length ? finding.lenses : ['other']),
      order: () => view.lenses.map((lens) => lens.id).concat(['other']),
      name: (key) => (byId(view.lenses, key) || { name: 'Reported outside the lenses' }).name,
    },
    kind: {
      key: (finding) => finding.kind,
      order: () => view.vocabulary.kinds.map((kind) => kind.id),
      name: (key) => byId(view.vocabulary.kinds, key).label,
    },
    status: { key: (finding) => finding.status, order: () => statusIds, tag: true },
  };

  function isVisible(finding) {
    return (state.effect === 'all' || finding.effect === state.effect) &&
      (state.status === 'all' || finding.status === state.status);
  }

  function buildHeader(grouping, key, count) {
    const row = document.createElement('tr');
    row.className = 'group';
    const cell = document.createElement('th');
    cell.colSpan = columns;
    cell.scope = 'colgroup';
    if (grouping.tag) {
      // A status header shows the status's chip, copied from a row of that status.
      const source = Array.from(rows.values()).find((entry) => entry.dataset.status === key);
      const tag = source && source.querySelector('td:last-child .ur-tag');
      cell.append(tag ? tag.cloneNode(true) : key);
    } else {
      cell.append(grouping.name(key));
    }
    const total = document.createElement('span');
    total.className = 'ur-muted';
    total.textContent = count + (count === 1 ? ' finding' : ' findings');
    cell.append(total);
    row.append(cell);
    return row;
  }

  function render() {
    const visible = view.findings.filter(isVisible);
    for (const button of effectButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.effect === state.effect));
    }
    for (const body of Array.from(table.tBodies)) body.remove();
    const pool = document.createElement('tbody');
    pool.hidden = true;
    for (const finding of view.findings) {
      if (!isVisible(finding)) pool.append(rows.get(finding.id));
    }
    const grouping = groupings[state.groupBy];
    if (!grouping) {
      const body = document.createElement('tbody');
      for (const finding of visible) body.append(rows.get(finding.id));
      table.append(body);
    } else {
      const groups = new Map();
      for (const finding of visible) {
        for (const key of [].concat(grouping.key(finding))) {
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(finding);
        }
      }
      const order = grouping.order ? grouping.order() : Array.from(groups.keys());
      const placed = new Set();
      for (const key of order) {
        // A row can stand in one place only, so a finding of several lenses appears under the first of them.
        const members = (groups.get(key) || []).filter((finding) => !placed.has(finding.id));
        if (members.length === 0) continue;
        const body = document.createElement('tbody');
        body.append(buildHeader(grouping, key, members.length));
        for (const finding of members) {
          placed.add(finding.id);
          body.append(rows.get(finding.id));
        }
        table.append(body);
      }
    }
    table.append(pool);
    shownCount.textContent = visible.length + ' of ' + view.findings.length + ' shown';
    wrap.hidden = visible.length === 0;
    noFindings.hidden = visible.length !== 0;
    updateExpandLabel();
  }

  function visibleDetails() {
    return view.findings.filter(isVisible).map((finding) => rows.get(finding.id).querySelector('details'));
  }

  function updateExpandLabel() {
    const details = visibleDetails();
    const allOpen = details.length > 0 && details.every((entry) => entry.open);
    expandAll.textContent = allOpen ? 'Collapse all findings' : 'Expand all findings';
  }

  function revealTarget() {
    const id = decodeURIComponent(location.hash.slice(1));
    const row = rows.get(id);
    if (!row) return;
    if (!isVisible(findings.get(id))) {
      state.effect = 'all';
      state.status = 'all';
      if (statusFilter) statusFilter.value = 'all';
      render();
    }
    row.querySelector('details').open = true;
    updateExpandLabel();
    if (row.scrollIntoView) row.scrollIntoView({ block: 'center' });
  }

  for (const button of effectButtons) {
    button.addEventListener('click', () => {
      state.effect = button.dataset.effect;
      render();
    });
  }
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      state.status = statusFilter.value;
      render();
    });
  }
  groupBy.addEventListener('change', () => {
    state.groupBy = groupBy.value;
    render();
  });
  expandAll.addEventListener('click', () => {
    const details = visibleDetails();
    const open = !details.every((entry) => entry.open);
    for (const entry of details) entry.open = open;
    updateExpandLabel();
  });
  table.addEventListener('toggle', updateExpandLabel, true);
  legendToggle.addEventListener('click', () => {
    const open = legend.hidden;
    legend.hidden = !open;
    legendToggle.setAttribute('aria-expanded', String(open));
    legendToggle.setAttribute('aria-pressed', String(open));
    layout.toggleAttribute('data-legend', open);
  });
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(view, null, 2));
      copyStatus.textContent = 'Copied.';
    } catch {
      copyStatus.textContent = 'The browser refused the copy.';
    }
  });
  addEventListener('hashchange', revealTarget);
  revealTarget();
})();
`;

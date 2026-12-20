/**
 * The client report page's script. It filters the server-rendered rows of the findings table by effect, keeps each
 * filter's pressed state and the count of shown findings, and shows every row again before the page prints.
 */
export const CLIENT_PAGE_SCRIPT = `(() => {
  'use strict';
  const rows = Array.from(document.querySelectorAll('#findings-wrap tbody tr'));
  const buttons = Array.from(document.querySelectorAll('button[data-effect]'));
  const shownCount = document.getElementById('shown-count');
  const wrap = document.getElementById('findings-wrap');
  const noFindings = document.getElementById('no-findings');
  if (!wrap) return;

  function show(effect) {
    let shown = 0;
    for (const row of rows) {
      const visible = effect === 'all' || row.dataset.effect === effect;
      row.hidden = !visible;
      if (visible) shown += 1;
    }
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.effect === effect));
    }
    shownCount.textContent = shown + ' of ' + rows.length + ' shown';
    wrap.hidden = shown === 0;
    noFindings.hidden = shown !== 0;
  }

  for (const button of buttons) {
    button.addEventListener('click', () => show(button.dataset.effect));
  }
  // The print form hides the filter, so it prints every finding.
  addEventListener('beforeprint', () => show('all'));
})();
`;

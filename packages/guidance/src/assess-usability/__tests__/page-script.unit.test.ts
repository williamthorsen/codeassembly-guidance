import { Script } from 'node:vm';

import { type Element, HTMLElement, HTMLSelectElement, Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { type ReportView, STATUSES, viewAt } from '../model.ts';
import { PAGE_SCRIPT } from '../page-script.ts';
import { renderReportPage } from '../render-page.ts';
import type { StageId } from '../schema.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

const openWindows: Window[] = [];

afterEach(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe('report page script', () => {
  it('filters the findings by effect and marks the pressed filter', () => {
    const page = openPage('developed');

    page.click('#effect-blocks');

    const blocks = page.view.findings.filter((finding) => finding.effect === 'blocks').map((finding) => finding.id);
    expect(page.visibleIds()).toEqual(blocks);
    expect(page.element('#effect-blocks').getAttribute('aria-pressed')).toBe('true');
    expect(page.element('#effect-all').getAttribute('aria-pressed')).toBe('false');
    expect(page.text('#shown-count')).toBe(`${blocks.length} of 19 shown`);

    page.click('#effect-all');

    expect(page.visibleIds()).toHaveLength(19);
  });

  it('filters the findings by status', () => {
    const page = openPage('developed');

    page.select('#status-filter', 'fixed');

    const fixed = page.view.findings.filter((finding) => finding.status === 'fixed').map((finding) => finding.id);
    expect(fixed.length).toBeGreaterThan(0);
    expect(page.visibleIds()).toEqual(fixed);
  });

  it('says so when no finding matches the filters', () => {
    const page = openPage('developed');
    const blocked = new Set(page.view.findings.filter((f) => f.effect === 'blocks').map((f) => f.status));
    const absent = STATUSES.find((status) => page.view.counts.byStatus[status.id] > 0 && !blocked.has(status.id));
    expect(absent).toBeDefined();

    page.click('#effect-blocks');
    page.select('#status-filter', absent?.id ?? '');

    expect(page.visibleIds()).toEqual([]);
    expect(page.element('#no-findings').hidden).toBe(false);
    expect(page.element('#findings-wrap').hidden).toBe(true);
    expect(page.text('#shown-count')).toBe('0 of 19 shown');
  });

  it.each([
    [
      'grouping',
      (view: ReportView) =>
        [...new Set(view.findings.map((finding) => finding.grouping))].map(
          (id) => `${id}: ${view.groupings.find((grouping) => grouping.id === id)?.title ?? ''}`,
        ),
    ],
    ['area', (view: ReportView) => [...new Set(view.findings.map((finding) => finding.area))]],
    ['lens', (view: ReportView) => [...view.lenses.map((lens) => lens.name), 'Reported outside the lenses']],
    ['kind', (view: ReportView) => view.vocabulary.kinds.map((kind) => kind.label)],
    [
      'status',
      (view: ReportView) =>
        STATUSES.filter((status) => view.counts.byStatus[status.id] > 0).map((status) => status.label),
    ],
  ])('groups the findings by %s, each finding once', (groupBy, expectedHeaders) => {
    const page = openPage('developed');

    page.select('#group-by', groupBy);

    const headers = page.groupHeaders();
    expect(expectedHeaders(page.view)).toEqual(expect.arrayContaining(headers));
    expect(headers).toEqual(expectedHeaders(page.view).filter((name) => headers.includes(name)));
    expect(page.visibleIds().toSorted()).toEqual(page.view.findings.map((finding) => finding.id).toSorted());
  });

  it('returns to the ranked list when grouping by nothing', () => {
    const page = openPage('developed');
    page.select('#group-by', 'kind');

    page.select('#group-by', 'rank');

    expect(page.groupHeaders()).toEqual([]);
    expect(page.visibleIds()).toEqual(page.view.findings.map((finding) => finding.id));
  });

  it('toggles the legend and its expanded and pressed states', () => {
    const page = openPage('triaged');
    const toggle = page.element('#legend-toggle');

    page.click('#legend-toggle');

    expect(page.element('#legend').hidden).toBe(false);
    expect([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-pressed')]).toEqual(['true', 'true']);
    expect(page.element('.findings-layout').hasAttribute('data-legend')).toBe(true);
    expect(toggle.textContent).toBe('Legend');

    page.click('#legend-toggle');

    expect(page.element('#legend').hidden).toBe(true);
    expect([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-pressed')]).toEqual(['false', 'false']);
  });

  it('expands and collapses every visible finding', () => {
    const page = openPage('assessed');
    page.click('#effect-slows');

    page.click('#expand-all');

    expect(page.openIds()).toEqual(page.visibleIds());
    expect(page.text('#expand-all')).toBe('Collapse all findings');

    page.click('#expand-all');

    expect(page.openIds()).toEqual([]);
    expect(page.text('#expand-all')).toBe('Expand all findings');
  });

  it('opens the finding that the fragment names, clearing a filter that hides it', () => {
    const page = openPage('developed');
    page.click('#effect-blocks');
    const hidden = page.view.findings.find((finding) => finding.effect !== 'blocks')?.id ?? '';

    page.window.location.hash = `#${hidden}`;
    page.window.dispatchEvent(new page.window.HashChangeEvent('hashchange'));

    expect(page.visibleIds()).toContain(hidden);
    expect(page.element('#effect-all').getAttribute('aria-pressed')).toBe('true');
    expect(page.openIds()).toEqual([hidden]);
  });

  it('opens the finding that the fragment names when the page loads', () => {
    const page = openPage('assessed', 'F07');

    expect(page.openIds()).toEqual(['F07']);
  });

  it('copies the view as JSON and confirms it', async () => {
    const written: string[] = [];
    const page = openPage('developed', undefined, (text) => {
      written.push(text);
      return Promise.resolve();
    });

    page.click('#copy-data');
    await page.window.happyDOM.waitUntilComplete();

    expect(page.text('#copy-status')).toBe('Copied.');
    expect(JSON.parse(written[0] ?? '')).toEqual(page.view);
  });

  it('names the problem when the browser refuses the copy', async () => {
    const page = openPage('developed', undefined, () => Promise.reject(new Error('denied')));

    page.click('#copy-data');
    await page.window.happyDOM.waitUntilComplete();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(page.text('#copy-status')).toBe('The browser refused the copy.');
  });
});

// region | Helpers

/** Narrows an element to an `HTMLElement`, failing the test on any other element. */
function assertIsHTMLElement(element: Element | null): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new TypeError(`expected an HTMLElement, got ${element?.tagName ?? 'null'}`);
  }
  return element;
}

/** Renders the fixture's page at a stage, loads it without its script, and runs the script against it. */
function openPage(stage: StageId, fragment?: string, writeText?: (text: string) => Promise<void>) {
  const view = viewAt(readFixtureReport(), stage);
  const html = renderReportPage(view).replace(`<script>\n${PAGE_SCRIPT}</script>`, '');
  const window = new Window({ url: `https://report.test/${fragment === undefined ? '' : `#${fragment}`}` });
  openWindows.push(window);
  window.document.write(html);
  if (writeText !== undefined) {
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
  }
  new Script(PAGE_SCRIPT).runInContext(window);

  const element = (selector: string) => assertIsHTMLElement(window.document.querySelector(selector));
  const findingRows = () =>
    [...window.document.querySelectorAll('table.findings tbody:not([hidden]) tr[id]')].map(assertIsHTMLElement);
  return {
    view,
    window,
    element,
    text: (selector: string) => element(selector).textContent,
    click: (selector: string) => {
      element(selector).click();
    },
    select: (selector: string, value: string) => {
      const select = element(selector);
      if (!(select instanceof HTMLSelectElement)) {
        throw new TypeError(`${selector} is not a select element`);
      }
      select.value = value;
      select.dispatchEvent(new window.Event('change'));
    },
    visibleIds: () => findingRows().map((row) => row.id),
    openIds: () =>
      findingRows()
        .filter((row) => row.querySelector('details')?.open === true)
        .map((row) => row.id),
    groupHeaders: () =>
      [...window.document.querySelectorAll('table.findings tr.group th')].map((cell) =>
        (cell.firstChild?.textContent ?? '').trim(),
      ),
  };
}

// endregion | Helpers

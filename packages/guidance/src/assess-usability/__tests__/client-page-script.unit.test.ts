import { Script } from 'node:vm';

import { type Element, HTMLElement, Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { CLIENT_PAGE_SCRIPT } from '../client-page-script.ts';
import { clientViewOf } from '../client-view.ts';
import { viewAt } from '../model.ts';
import { renderClientPage } from '../render-client-page.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

const openWindows: Window[] = [];

afterEach(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe('client page script', () => {
  it('shows only the findings of the pressed effect, and marks the pressed filter', () => {
    const page = openPage();

    page.click('#effect-blocks');

    expect(page.visibleIds()).toEqual(['F01', 'F02']);
    expect(page.element('#effect-blocks').getAttribute('aria-pressed')).toBe('true');
    expect(page.element('#effect-all').getAttribute('aria-pressed')).toBe('false');
    expect(page.element('#shown-count').textContent).toBe('2 of 19 shown');

    page.click('#effect-all');

    expect(page.visibleIds()).toHaveLength(19);
    expect(page.element('#shown-count').textContent).toBe('19 of 19 shown');
  });

  it('shows the empty message when no finding has the effect', () => {
    const report = readFixtureReport();
    const page = openPage({ ...report, findings: report.findings.filter((finding) => finding.effect !== 'polish') });

    page.click('#effect-polish');

    expect(page.element('#findings-wrap').hidden).toBe(true);
    expect(page.element('#no-findings').hidden).toBe(false);

    page.click('#effect-all');

    expect(page.element('#findings-wrap').hidden).toBe(false);
    expect(page.element('#no-findings').hidden).toBe(true);
  });

  it('shows every finding before the page prints', () => {
    const page = openPage();

    page.click('#effect-blocks');
    page.window.dispatchEvent(new page.window.Event('beforeprint'));

    expect(page.visibleIds()).toHaveLength(19);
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

/** Renders a report's client page at its latest stage, loads it without its script, and runs the script against it. */
function openPage(report = readFixtureReport()) {
  const html = renderClientPage(clientViewOf(viewAt(report))).replace(`<script>\n${CLIENT_PAGE_SCRIPT}</script>`, '');
  const window = new Window({ url: 'https://report.test/' });
  openWindows.push(window);
  window.document.write(html);
  new Script(CLIENT_PAGE_SCRIPT).runInContext(window);

  const element = (selector: string) => assertIsHTMLElement(window.document.querySelector(selector));
  return {
    window,
    element,
    click: (selector: string) => {
      element(selector).click();
    },
    visibleIds: () =>
      [...window.document.querySelectorAll('#findings-wrap tbody tr')]
        .map(assertIsHTMLElement)
        .filter((row) => !row.hidden)
        .map((row) => row.querySelector('th')?.textContent),
  };
}

// endregion | Helpers

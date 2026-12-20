import { Script } from 'node:vm';

import { type Element, HTMLElement, type ShadowRoot, Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { clientViewOf } from '../client-view.ts';
import { renderDrawerScript } from '../drawer-script.ts';
import { viewAt } from '../model.ts';
import type { Report } from '../schema.ts';
import { collectKeys, FORBIDDEN_KEYS, internalValuesOf } from '../test-utils/client-view-leaks.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

/** A host page that shows the changes G1, G2, and G3; the fixture's G4 and G5 name a demo that it lacks. */
const HOST_PAGE = `<!DOCTYPE html><html><head><style>
button { color: rgb(255, 0, 0); font-size: 40px; }
.card { display: none; }
</style></head><body>
<div data-ur-demo="G1">Queue</div>
<table><thead><tr><th data-ur-demo="G2" style="position: sticky">Severity</th></tr></thead></table>
<p data-ur-demo="G3">Filters</p>
</body></html>`;

const openWindows: Window[] = [];

afterEach(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe(renderDrawerScript, () => {
  it('marks each change whose demo names an element of the host page, and no other change', () => {
    const page = openPage();

    expect(page.markers().map((marker) => marker.getAttribute('data-ur-marker'))).toEqual(['G1', 'G2', 'G3']);
    expect(page.markerButton('G1').textContent).toBe('Change 1');
    expect(page.inShadow('#change-G1 [data-locate]').hidden).toBe(false);
    expect(page.inShadow('#change-G4 [data-locate]').hidden).toBe(true);
    expect(page.inShadow('#marker-note').hidden).toBe(false);
    expect(page.inShadow('#change-G1 [data-status]').hidden).toBe(true);
    expect(page.inShadow('#change-G4 [data-status]').hidden).toBe(false);
  });

  it('positions a static target for its marker and leaves a positioned one as it is', () => {
    const page = openPage();

    expect(page.host('[data-ur-demo="G1"]').style.position).toBe('relative');
    expect(page.host('[data-ur-demo="G2"]').style.position).toBe('sticky');
  });

  it('highlights the located change on the host page and clears the previous highlight', () => {
    const page = openPage();

    page.inShadow('#change-G1 [data-locate]').click();

    expect(page.host('[data-ur-demo="G1"]').style.outline).toMatch(/(^| )3px( |$)/);
    expect(page.inShadow('#change-G1').hasAttribute('data-selected')).toBe(true);

    page.inShadow('#change-G2 [data-locate]').click();

    expect(page.host('[data-ur-demo="G1"]').style.outline).toBe('');
    expect(page.host('[data-ur-demo="G2"]').style.outline).toMatch(/(^| )3px( |$)/);
    expect(page.inShadow('#change-G1').hasAttribute('data-selected')).toBe(false);
  });

  it('opens the change of a marker that is pressed', () => {
    const page = openPage();
    page.inShadow('#close').click();

    page.markerButton('G3').click();

    expect(page.inShadow('#panel').hidden).toBe(false);
    expect(page.inShadow('#change-G3').hasAttribute('data-selected')).toBe(true);
  });

  it('shows only the findings of the pressed effect, and hides the cards that it leaves empty', () => {
    const page = openPage();

    page.inShadow('#effect-blocks').click();

    const shown = page.shadowAll('#by-change .findings > li').filter((item) => !item.hidden);
    expect(shown.map((item) => item.getAttribute('data-effect'))).toEqual(['blocks', 'blocks']);
    const cards = page.shadowAll('#by-change > .card').filter((card) => !card.hidden);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.querySelector(':scope [data-count]')?.textContent).toMatch(/ with this effect$/);
    }
    expect(page.inShadow('#effect-blocks').getAttribute('aria-pressed')).toBe('true');
    expect(page.inShadow('#effect-all').getAttribute('aria-pressed')).toBe('false');

    page.inShadow('#effect-all').click();

    expect(page.shadowAll('#by-change > .card').filter((card) => card.hidden)).toEqual([]);
  });

  it('shows the empty message when no finding has the effect', () => {
    const report = readFixtureReport();
    const page = openPage({ ...report, findings: report.findings.filter((finding) => finding.effect !== 'polish') });

    page.inShadow('#effect-polish').click();

    expect(page.inShadow('#no-findings').hidden).toBe(false);
  });

  it('switches between the list by change and the list by finding', () => {
    const page = openPage();

    page.inShadow('#view-finding').click();

    expect(page.inShadow('#by-change').hidden).toBe(true);
    expect(page.inShadow('#by-finding').hidden).toBe(false);
    expect(page.inShadow('#view-finding').getAttribute('aria-pressed')).toBe('true');

    page.inShadow('#by-finding a.goto').click();

    expect(page.inShadow('#by-change').hidden).toBe(false);
    expect(page.inShadow('#change-G1').hasAttribute('data-selected')).toBe(true);
  });

  it('opens on a wide window, pushing the page aside, and closes on the close button or Escape', () => {
    const page = openPage();

    expect(page.inShadow('#panel').hidden).toBe(false);
    expect(page.window.document.body.style.marginRight).toBe('27rem');

    page.inShadow('#close').click();

    expect(page.inShadow('#panel').hidden).toBe(true);
    expect(page.inShadow('#opener').getAttribute('aria-expanded')).toBe('false');
    expect(page.shadow().activeElement?.id).toBe('opener');
    expect(page.window.document.body.style.marginRight).toBe('');

    page.inShadow('#opener').click();

    expect(page.shadow().activeElement?.id).toBe('close');

    page.inShadow('#close').dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(page.inShadow('#panel').hidden).toBe(true);
    expect(page.shadow().activeElement?.id).toBe('opener');
  });

  it('starts closed on a narrow window, and covers the page when opened', () => {
    const page = openPage(readFixtureReport(), 600);

    expect(page.inShadow('#panel').hidden).toBe(true);

    page.inShadow('#opener').click();

    expect(page.inShadow('#panel').hidden).toBe(false);
    expect(page.window.document.body.style.marginRight).toBe('');
  });

  it('closes on a narrow window to show the located change, and focuses its marker', () => {
    const page = openPage(readFixtureReport(), 600);
    page.inShadow('#opener').click();

    page.inShadow('#change-G2 [data-locate]').click();

    expect(page.inShadow('#panel').hidden).toBe(true);
    expect(page.host('[data-ur-demo="G2"]').style.outline).toMatch(/(^| )3px( |$)/);
    expect(page.markers()[1]?.shadowRoot?.activeElement).toBe(page.markerButton('G2'));
  });

  it('defines the element once and mounts one drawer when the script loads twice', () => {
    const page = openPage();

    page.run();

    expect(page.window.document.querySelectorAll('usability-drawer')).toHaveLength(1);
    expect(page.markers()).toHaveLength(3);
  });

  it('keeps the host page and the drawer from styling each other', () => {
    const page = openPage();
    const style = (element: Element) => page.window.getComputedStyle(element);

    expect(style(page.inShadow('#change-G1')).display).not.toBe('none');
    expect(style(page.inShadow('#close')).fontSize).not.toBe('40px');
    expect(style(page.markerButton('G1')).color).not.toBe('rgb(255, 0, 0)');
    expect(page.window.document.querySelectorAll('style, link')).toHaveLength(1);
  });

  it('does not contain any field that the client view omits', () => {
    const report = readFixtureReport();
    const script = renderDrawerScript(clientViewOf(viewAt(report, 'developed')));
    const embedded: unknown = JSON.parse(/^const VIEW = (.*);$/m.exec(script)?.[1] ?? 'null');

    expect(embedded).not.toBeNull();
    expect(collectKeys(embedded).filter((key) => FORBIDDEN_KEYS.has(key))).toEqual([]);
    expect(internalValuesOf(report).filter((value) => script.includes(value))).toEqual([]);
  });

  it('can be inlined in a script element, whatever the report text contains', () => {
    const report = readFixtureReport();
    const [first, ...rest] = report.findings;
    if (first === undefined) throw new Error('the fixture report has no finding');
    const view = clientViewOf(viewAt({ ...report, findings: [{ ...first, title: 'Ends </script> here' }, ...rest] }));

    expect(renderDrawerScript(view)).not.toMatch(/<\/script/i);
  });
});

// region | Helpers

/** Narrows an element to an `HTMLElement`, failing the test on any other element. */
function assertIsHTMLElement(element: Element | null | undefined): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new TypeError(`expected an HTMLElement, got ${element?.tagName ?? 'nothing'}`);
  }
  return element;
}

/** Loads the host page in a window of a width, and runs the drawer script of a report at its latest stage against it. */
function openPage(report: Report = readFixtureReport(), width = 1280) {
  const window = new Window({ url: 'https://prototype.test/', width, height: 900 });
  openWindows.push(window);
  window.document.write(HOST_PAGE);
  const script = new Script(renderDrawerScript(clientViewOf(viewAt(report))));
  const run = (): void => {
    script.runInContext(window);
  };
  run();

  const shadow = (): ShadowRoot => {
    const root = window.document.querySelector('usability-drawer')?.shadowRoot;
    if (!root) throw new Error('the drawer is not mounted');
    return root;
  };
  const markers = () => [...window.document.querySelectorAll('[data-ur-marker]')];
  return {
    window,
    run,
    shadow,
    markers,
    host: (selector: string) => assertIsHTMLElement(window.document.querySelector(selector)),
    inShadow: (selector: string) => assertIsHTMLElement(shadow().querySelector(selector)),
    shadowAll: (selector: string) => [...shadow().querySelectorAll(selector)].map(assertIsHTMLElement),
    markerButton: (changeId: string) =>
      assertIsHTMLElement(
        markers()
          .find((marker) => marker.getAttribute('data-ur-marker') === changeId)
          ?.shadowRoot?.querySelector('button'),
      ),
  };
}

// endregion | Helpers

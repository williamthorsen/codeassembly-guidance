import { type Document, type Element, Window } from 'happy-dom';
import { afterAll, describe, expect, it } from 'vitest';

import { clientViewOf } from '../client-view.ts';
import { viewAt } from '../model.ts';
import { renderDrawerMarkup } from '../render-drawer.ts';
import type { Report, StageId } from '../schema.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

const openWindows: Window[] = [];

afterAll(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe(renderDrawerMarkup, () => {
  it('renders the same markup twice from one view', () => {
    const view = clientViewOf(viewAt(readFixtureReport(), 'developed'));

    expect(renderDrawerMarkup(view)).toBe(renderDrawerMarkup(view));
  });

  describe('at the developed stage', () => {
    const document = openDocument(readFixtureReport(), 'developed');

    it('renders the opener and a hidden drawer', () => {
      const opener = document.querySelector('#opener');
      expect(opener?.textContent).toBe('Usability findings19');
      expect(opener?.getAttribute('aria-expanded')).toBe('false');
      expect(opener?.getAttribute('aria-controls')).toBe('panel');
      expect(document.querySelector('#panel')?.hasAttribute('hidden')).toBe(true);
      expect(document.querySelector('#panel')?.getAttribute('aria-label')).toBe('Usability findings');
    });

    it('names the product and the date of the assessment', () => {
      expect(document.querySelector('.panel > header .ur-muted')?.textContent).toBe(
        'Security review queue page, assessed 18 Dec 2026',
      );
    });

    it('renders the list-by switch and the effect filter, with the list by change shown', () => {
      expect(texts(document, '[aria-label="List by"] button')).toEqual(['Change', 'Finding']);
      expect(document.querySelector('#view-change')?.getAttribute('aria-pressed')).toBe('true');
      expect(texts(document, '[aria-label="Show findings by effect"] button')).toEqual([
        'All 19',
        'Blocks 2',
        'Slows 5',
        'Confuses 9',
        'Polish 3',
      ]);
      expect(document.querySelector('#by-change')?.hasAttribute('hidden')).toBe(false);
      expect(document.querySelector('#by-finding')?.hasAttribute('hidden')).toBe(true);
    });

    it('renders a card per change with its status, its count, and its findings', () => {
      const cards = document.querySelectorAll('#by-change [data-change]');
      expect(cards).toHaveLength(8);
      const first = cards[0];
      expect(first?.querySelector('h3')?.textContent).toMatch(/^Change 1: /);
      expect(first?.querySelector(':scope [data-status] .ur-tag')?.textContent).toBe('Fixed');
      expect(first?.querySelector('[data-count]')?.textContent).toBe('Addresses 6 findings');
      expect(first?.querySelectorAll(':scope .findings > li')).toHaveLength(6);
      expect(first?.querySelector('[data-locate]')?.getAttribute('aria-label')).toBe('Show change 1 in the prototype');
    });

    it('renders a card per finding that links to its change', () => {
      const cards = document.querySelectorAll('#by-finding .card');
      expect(cards).toHaveLength(19);
      const link = cards[0]?.querySelector('a.goto');
      expect(link?.getAttribute('href')).toBe('#change-G1');
      expect(link?.textContent).toMatch(/^Change 1: /);
    });

    it('opens each finding to where it was found, what was observed, and what was expected', () => {
      const finding = document.querySelector('#by-change .findings > li');
      expect(finding?.getAttribute('data-effect')).toBe('blocks');
      expect(texts(finding, 'dt')).toEqual(['Where', 'Observed', 'Expected']);
    });
  });

  it('omits every status before triage', () => {
    const document = openDocument(readFixtureReport(), 'assessed');

    expect(document.querySelectorAll('[data-status]')).toHaveLength(0);
    expect(document.querySelectorAll('.ur-state')).toHaveLength(0);
  });

  it('lists the findings without a change, and says so on their cards', () => {
    const report = readFixtureReport();
    const document = openDocument(
      { ...report, findings: report.findings.map((f) => (f.id === 'F19' ? { ...f, grouping: undefined } : f)) },
      'developed',
    );

    const unaddressed = document.querySelector('#by-change [data-unaddressed]');
    expect(unaddressed?.querySelector('h3')?.textContent).toBe('Findings without a change yet');
    expect(unaddressed?.querySelectorAll(':scope .findings > li')).toHaveLength(1);
    expect(texts(document, '#by-finding .card > .ur-muted')).toContain('No change addresses this finding yet.');
  });

  it('escapes the report text, rendering a backticked span as code', () => {
    const report = readFixtureReport();
    const [first, ...rest] = report.findings;
    if (first === undefined) throw new Error('the fixture report has no finding');
    const document = openDocument(
      { ...report, findings: [{ ...first, title: 'Shows `<b>` and <i>raw</i> tags' }, ...rest] },
      'developed',
    );

    const title = document.querySelector('#by-change .findings > li .title');
    expect(title?.querySelector('code')?.textContent).toBe('<b>');
    expect(title?.querySelector('i')).toBeNull();
    expect(title?.textContent).toBe('Shows <b> and <i>raw</i> tags');
  });
});

// region | Helpers

/** Renders the drawer's markup for a report at a stage and parses it into a document. */
function openDocument(report: Report, stage: StageId): Document {
  const window = new Window();
  openWindows.push(window);
  window.document.body.innerHTML = renderDrawerMarkup(clientViewOf(viewAt(report, stage)));
  return window.document;
}

/** Returns the text of each element that a selector matches. */
function texts(root: Document | Element | null, selector: string): string[] {
  return [...(root?.querySelectorAll(selector) ?? [])].map((element) => element.textContent.trim());
}

// endregion | Helpers

import { type Document, type Element, Window } from 'happy-dom';
import { afterAll, describe, expect, it } from 'vitest';

import { clientViewOf } from '../client-view.ts';
import { viewAt } from '../model.ts';
import { renderClientPage } from '../render-client-page.ts';
import type { Report, StageId } from '../schema.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

const openWindows: Window[] = [];

afterAll(async () => {
  await Promise.all(openWindows.splice(0).map((window) => window.happyDOM.close()));
});

describe(renderClientPage, () => {
  it('renders the same page twice from one view', () => {
    const view = clientViewOf(viewAt(readFixtureReport(), 'developed'));

    expect(renderClientPage(view)).toBe(renderClientPage(view));
  });

  describe('at the developed stage', () => {
    const document = openDocument(readFixtureReport(), 'developed');

    it('renders the sections in order', () => {
      expect(texts(document, 'main > section > h2')).toEqual([
        'Summary',
        'Findings at a glance',
        'What was found, and what changed',
        'About this assessment',
      ]);
      expect(texts(document, '[aria-labelledby=about] h3')).toEqual([
        'Effect on the user',
        'Scope and method',
        'Limits',
      ]);
    });

    it('titles the page and names the product and the assessment', () => {
      expect(document.querySelector('h1')?.textContent).toBe('Security review queue page: Usability report');
      expect(texts(document, 'header dd')).toEqual(['Security review queue page', '18 Dec 2026, in a browser']);
    });

    it('renders the findings table with a status column', () => {
      expect(texts(document, '#findings-wrap thead th')).toEqual([
        'ID',
        'Effect',
        'Finding',
        'Reach',
        'Addressed by',
        'Status',
      ]);
      const first = document.querySelector('#findings-wrap tbody tr');
      expect(first?.querySelector('th')?.textContent).toBe('F01');
      expect(first?.querySelector('a')?.getAttribute('href')).toBe('#G1');
      expect(first?.querySelector('a')?.textContent).toBe('Change 1');
    });

    it('renders a card per change, named by what it changed or will change', () => {
      const cards = [...document.querySelectorAll('article.change')];

      expect(cards.map((card) => card.id)).toEqual(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8']);
      expect(cards[0]?.querySelector('h3')?.textContent).toBe(
        "Change 1: Explain the page's vocabulary in visible text",
      );
      expect(cards[0]?.querySelector('.ur-status-fixed')).not.toBeNull();
      expect(texts(cards[0], 'h4')).toEqual(['What was found (6)', 'What changed']);
      expect(texts(cards[5], 'h4')[1]).toBe('What will change');
      expect(cards[7]?.textContent).toContain('Not designed yet.');
    });

    it('splits the scope into its paragraphs and lists the limits', () => {
      expect(document.querySelectorAll('#scope p')).toHaveLength(2);
      expect(document.querySelectorAll('#limits li')).toHaveLength(2);
    });

    it('omits the findings without a change when every finding has one', () => {
      expect(document.querySelector('#unaddressed')).toBeNull();
    });

    it('places every control in a screen-only element', () => {
      const controls = [...document.querySelectorAll('button, select, [role=group]')];

      expect(controls.length).toBeGreaterThan(0);
      expect(controls.filter((control) => control.closest('.screen-only') === null)).toEqual([]);
    });
  });

  describe('at the assessed stage', () => {
    const document = openDocument(readFixtureReport(), 'assessed');

    it('omits every status', () => {
      expect(texts(document, '#findings-wrap thead th')).not.toContain('Status');
      expect(document.querySelectorAll('.ur-state')).toHaveLength(0);
    });
  });

  it('omits the client text, the scope, and the limits of a report without a client section', () => {
    const { client: _client, ...report } = readFixtureReport();
    const document = openDocument(report, 'developed');

    expect(document.querySelector('.summary > p')).toBeNull();
    expect(document.querySelector('#scope')).toBeNull();
    expect(document.querySelector('#limits')).toBeNull();
    expect(document.querySelector('#effects')).not.toBeNull();
  });

  it('lists the findings without a change', () => {
    const report = readFixtureReport();
    const document = openDocument(
      { ...report, findings: report.findings.map((f) => (f.id === 'F19' ? { ...f, grouping: undefined } : f)) },
      'developed',
    );

    expect(texts(document, '#unaddressed ~ div .found-head .id')).toEqual(['F19']);
    const row = [...document.querySelectorAll('#findings-wrap tbody tr')].find((entry) =>
      entry.textContent.startsWith('F19'),
    );
    expect(row?.textContent).toContain('None yet');
  });

  it('shows the status of a finding without a change from its own records', () => {
    const report = readFixtureReport();
    const document = openDocument(
      {
        ...report,
        findings: report.findings.map((f) => (f.id === 'F19' ? { ...f, grouping: undefined } : f)),
        records: [{ stage: 'triaged', type: 'disposition', subject: 'F19', disposition: 'declined' }],
      },
      'triaged',
    );

    const row = [...document.querySelectorAll('#findings-wrap tbody tr')].find((entry) =>
      entry.textContent.startsWith('F19'),
    );
    expect(row?.querySelector('.ur-status-declined')).not.toBeNull();
  });

  it('names each landmark differently', () => {
    const page = renderClientPage(clientViewOf(viewAt(readFixtureReport(), 'developed')));
    const headings = new Map(page.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g).map((match) => [match[1], match[2]]));
    const names = [
      ...page.matchAll(/aria-labelledby="([^"]+)"/g).map((match) => headings.get(match[1] ?? '')),
      ...page.matchAll(/role="region" aria-label="([^"]+)"/g).map((match) => match[1]),
    ];

    expect(names.length).toBeGreaterThan(4);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it('does not contain any source id, evidence path, ticket, pull request, or file path of the report', () => {
    const report = readFixtureReport();
    const page = renderClientPage(clientViewOf(viewAt(report, 'developed')));
    const internal = [
      ...report.findings.flatMap((finding) => finding.evidence),
      ...report.findings.flatMap((finding) => finding.sources).filter((source) => /^[A-Z]{2}\d+$/.test(source)),
      report.subject.evidenceRoot,
      report.subject.repository,
      report.subject.commit,
      ...report.records.flatMap((record) =>
        record.type === 'disposition' ? (record.ticket ?? []) : [record.pullRequest ?? [], record.files ?? []].flat(),
      ),
    ];

    expect([...new Set(internal)].filter((value) => containsWord(page, value))).toEqual([]);
  });
});

// region | Helpers

/** Renders the client page of a report at a stage and parses it, without running its script. */
function openDocument(report: Report, stage: StageId) {
  const window = new Window();
  openWindows.push(window);
  window.document.write(
    renderClientPage(clientViewOf(viewAt(report, stage))).replace(/<script>[\s\S]*?<\/script>/, ''),
  );
  return window.document;
}

/** Returns whether a text contains a value that is not part of a longer word. */
function containsWord(text: string, value: string): boolean {
  const escaped = value.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`);
  return new RegExp(String.raw`(?<!\w)${escaped}(?!\w)`).test(text);
}

/** Returns the trimmed text of each element that a selector matches. */
function texts(root: Document | Element | undefined, selector: string): string[] {
  return [...(root?.querySelectorAll(selector) ?? [])].map((element) => element.textContent.trim());
}

// endregion | Helpers

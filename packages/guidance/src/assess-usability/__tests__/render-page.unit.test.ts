import { describe, expect, it } from 'vitest';

import { viewAt } from '../model.ts';
import { PAGE_ELEMENT_IDS } from '../page-markup.ts';
import { renderReportPage } from '../render-page.ts';
import { buildReport } from '../test-utils/build-report.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

describe(renderReportPage, () => {
  it('renders the same page twice from one view', () => {
    const view = viewAt(readFixtureReport(), 'developed');

    expect(renderReportPage(view)).toBe(renderReportPage(view));
  });

  describe('at the assessed stage', () => {
    const page = renderReportPage(viewAt(readFixtureReport(), 'assessed'));

    it('omits every status column, control, and stat', () => {
      expect(page).not.toContain('<th scope="col">Status</th>');
      expect(page).not.toContain('id="status-filter"');
      expect(page).not.toContain('<option value="status"');
      expect(page).not.toContain('<h3>Status</h3>');
      expect(page).not.toContain('findings not fixed yet');
      expect(page).not.toContain('<th scope="col">Disposition</th>');
      expect(page).not.toContain('<th scope="col">Latest solution</th>');
    });

    it('titles the groupings as proposed', () => {
      expect(page).toContain('<h2 id="groupings">Proposed groupings</h2>');
    });
  });

  describe('at the triaged stage', () => {
    const page = renderReportPage(viewAt(readFixtureReport(), 'triaged'));

    it('shows the status column, control, legend entry, and stat', () => {
      expect(page).toContain('<th scope="col">Status</th>');
      expect(page).toContain('id="status-filter"');
      expect(page).toContain('<option value="status">Status</option>');
      expect(page).toContain('<h3>Status</h3>');
      expect(page).toContain('findings not fixed yet');
      expect(page).toContain('<th scope="col">Disposition</th>');
    });

    it('titles the groupings with their solutions', () => {
      expect(page).toContain('<h2 id="groupings">Groupings and solutions</h2>');
    });

    it('does not change when a record of a later stage is appended', () => {
      const report = readFixtureReport();
      report.records.push({
        stage: 'developed',
        type: 'solution',
        subject: 'G2',
        text: 'Merged.',
        pullRequest: '#450',
      });

      expect(renderReportPage(viewAt(report, 'triaged'))).toBe(page);
      expect(renderReportPage(viewAt(report, 'developed'))).not.toBe(
        renderReportPage(viewAt(readFixtureReport(), 'developed')),
      );
    });
  });

  it('gives its own elements only the ids that the validator reserves', () => {
    const view = viewAt(readFixtureReport(), 'developed');
    const rowIds = new Set([...view.findings, ...view.groupings, ...view.ideas].map((entry) => entry.id));
    const pageIds = new Set(
      renderReportPage(view)
        .matchAll(/\sid="([^"]+)"/g)
        .map((match) => match[1] ?? ''),
    );

    expect([...pageIds].filter((id) => !rowIds.has(id) && !PAGE_ELEMENT_IDS.has(id))).toEqual([]);
  });

  it('omits each section whose list is empty', () => {
    const report = buildReport({ findings: [] });
    report.groupings = [];
    report.ideas = [];
    report.useCases = [];

    const page = renderReportPage(viewAt(report));

    for (const id of ['findings', 'groupings', 'use-cases', 'ideas', 'unknowns']) {
      expect(page).not.toContain(`<h2 id="${id}">`);
    }
    expect(page).toContain('<h2 id="method">Method</h2>');
  });

  it('escapes report text and renders each backticked span as code', () => {
    const page = renderReportPage(
      viewAt(buildReport({ findings: [{ id: 'F1', title: 'The <b> tag in `a<b>` shows' }] })),
    );

    expect(page).toContain('<summary>The &lt;b&gt; tag in <code>a&lt;b&gt;</code> shows</summary>');
  });

  it('embeds the view as JSON that cannot close its script element', () => {
    const view = viewAt(buildReport({ findings: [{ id: 'F1', title: 'Ends with </script>' }] }));
    const page = renderReportPage(view);
    const embedded = /<script type="application\/json" id="report-data">(.*?)<\/script>/s.exec(page)?.[1] ?? '';

    expect(embedded).not.toContain('<');
    expect(JSON.parse(embedded)).toEqual(view);
  });

  it('formats the assessment date without depending on the machine', () => {
    expect(renderReportPage(viewAt(readFixtureReport()))).toContain('18 Dec 2026, in a browser');
  });

  it('links tickets and pull requests into the repository', () => {
    const page = renderReportPage(viewAt(readFixtureReport(), 'developed'));

    expect(page).toContain('<a href="https://github.com/williamthorsen/codeassembly-guidance/issues/431">#431</a>');
    expect(page).toContain('<a href="https://github.com/williamthorsen/codeassembly-guidance/pull/441">#441</a>');
  });

  it('names each landmark differently', () => {
    const page = renderReportPage(viewAt(readFixtureReport(), 'developed'));
    const headings = new Map(page.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g).map((match) => [match[1], match[2]]));
    const names = [
      ...page.matchAll(/aria-labelledby="([^"]+)"/g).map((match) => headings.get(match[1] ?? '')),
      ...page.matchAll(/role="region" aria-label="([^"]+)"/g).map((match) => match[1]),
    ];

    expect(names.length).toBeGreaterThan(4);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it('does not make any external request', () => {
    const page = renderReportPage(viewAt(readFixtureReport()));

    expect(page).not.toMatch(/<link|<script[^>]+src=|<img/);
  });
});

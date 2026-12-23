import { describe, expect, it } from 'vitest';

import { renderDeliverable } from '../deliverable-html.ts';
import type { ReportResult } from '../report.ts';
import { parseReportTemplate, readReportTemplate } from '../report-template.ts';
import { buildFollowUp, buildReportFinding } from '../test-utils/build-report-finding.ts';
import { buildDocumentFacts } from '../test-utils/build-report-notes.ts';
import { buildReportResult, buildResolvedFinding } from '../test-utils/build-report-result.ts';
import { resolveReportTemplate } from '../test-utils/library-content.ts';

const SEVERITY_DEFINITIONS = '**Likelihood**:\n\n- Low: The flaw needs privileged access.';

describe(renderDeliverable, () => {
  it('gives every finding a summary row and a card', () => {
    const report = buildReportResult();

    const html = render(report);

    expect(countMatches(html, '<article class="card">')).toBe(report.findings.length);
    for (const name of ['M03: Any visitor can reset any password', 'M01: Any user can read another user’s account']) {
      expect(readSection(html, 'summary-of-findings')).toContain(name);
      expect(readSection(html, 'detailed-findings')).toContain(`<h4>${name}</h4>`);
    }
  });

  it("states a finding's severity as a labelled badge with its likelihood and impact in words, and links its CWE", () => {
    const card = readSection(render(), 'detailed-findings');

    expect(card).toContain('<span class="badge badge-critical">Critical</span> Likelihood: High, Impact: High');
    expect(card).toContain(
      '<a href="https://cwe.mitre.org/data/definitions/639.html">CWE-639</a>: Authorization Bypass Through User-Controlled Key',
    );
  });

  it('groups the cards by label, and names the theme of each finding by its root cause', () => {
    const report = buildReportResult({
      findings: [buildReportFinding(), buildReportFinding({ id: 'M02', label: 'Supplementary', entry: 'S03' })],
    });

    const section = readSection(render(report), 'detailed-findings');

    expect(section.indexOf('<h3>OWASP Top 10</h3>')).toBeLessThan(section.indexOf('<h3>Supplementary</h3>'));
    expect(section).toContain('<dt>Theme</dt><dd>Handlers trust the account ID in the request</dd>');
  });

  it('places the sections in its own order, whatever the order of the template', () => {
    const template = [
      '---',
      'variant: default',
      '---',
      '<!-- report:severity-scale -->',
      '<!-- report:recommendations -->',
      '<!-- report:detailed-findings -->',
      '<!-- report:summary-of-findings -->',
      '<!-- report:themes -->',
      '<!-- report:executive-summary -->',
      '<!-- report:header -->',
    ].join('\n\n');

    const html = render(buildReportResult(), template);

    const ids = ['cover', 'executive-summary', 'themes', 'summary-of-findings', 'detailed-findings', 'recommendations'];
    const positions = [...ids, 'appendices', 'severity-scale'].map((id) => html.indexOf(`id="${id}"`));
    expect(positions).toStrictEqual(positions.toSorted((a, b) => a - b));
    expect(positions).not.toContain(-1);
  });

  it('omits each section whose block the template does not place, and never shows the queue-item blocks', () => {
    const template = [
      '---',
      'variant: default',
      '---',
      '<!-- report:header -->',
      '<!-- report:detailed-findings -->',
      '<!-- report:other-rows -->',
      '<!-- report:dismissed-leads -->',
    ].join('\n\n');

    const html = render(buildReportResult(), template);

    expect(html).toContain('id="detailed-findings"');
    for (const id of [
      'executive-summary',
      'themes',
      'recommendations',
      'appendices',
      'other-rows',
      'dismissed-leads',
    ]) {
      expect(html).not.toContain(`id="${id}"`);
    }
  });

  it('renders each report-notes section under the heading that the template gives it, before the appendices', () => {
    const template = [
      '---',
      'variant: default',
      '---',
      '<!-- report:header -->',
      '## Data protection\n\n<!-- report:section data-protection -->',
      '<!-- report:scope-and-method -->',
    ].join('\n\n');
    const report = buildReportResult({
      sections: [{ key: 'data-protection', term: 'SOW 4.2', text: 'Personal data stays in the **EU**.' }],
    });

    const html = render(report, template);

    expect(html).toContain('<h2>Data protection</h2>\n<p>Personal data stays in the <strong>EU</strong>.</p>');
    expect(html.indexOf('id="section-data-protection"')).toBeLessThan(html.indexOf('id="appendices"'));
  });

  it("ends the appendices with the default template's disclaimer, and omits it for the interim template", () => {
    const withDisclaimer = render();
    const interim = renderDeliverable(buildReportResult({ template: { file: 'interim.md', variant: 'interim' } }), {
      document: buildDocumentFacts(),
      template: readReportTemplate(resolveReportTemplate('interim')),
      severityDefinitions: SEVERITY_DEFINITIONS,
    });

    expect(readSection(withDisclaimer, 'disclaimer')).toContain('It is not a certified audit or a penetration test.');
    expect(interim).not.toContain('id="disclaimer"');
    expect(readSection(interim, 'cover')).toContain(
      '<p class="marking">Preliminary findings, delivered before a retest</p>',
    );
  });

  it('marks the cover of a rehearsal as not deliverable, and leaves the cover of a review unmarked', () => {
    expect(readSection(render(buildReportResult({ deliverable: false })), 'cover')).toContain(
      '<p class="marking">Rehearsal: not deliverable</p>',
    );
    expect(readSection(render(), 'cover')).not.toContain('class="marking"');
  });

  it("states the document's facts and its control table on the cover, without a client row when there is none", () => {
    const cover = readSection(render(), 'cover');
    const withoutClient = readSection(
      renderDeliverable(buildReportResult(), {
        document: buildDocumentFacts({ client: null }),
        template: readReportTemplate(resolveReportTemplate('default')),
        severityDefinitions: SEVERITY_DEFINITIONS,
      }),
      'cover',
    );

    expect(cover).toContain('<dt>Client</dt><dd>Acme Ltd</dd>');
    expect(cover).toContain(`<dt>Reviewed commit</dt><dd><code>${'b'.repeat(40)}</code></dd>`);
    expect(cover).toContain('<tr><td>1.0</td><td>2026-03-03</td><td>Ada Lovelace</td><td>First issue.</td></tr>');
    expect(withoutClient).not.toContain('<dt>Client</dt>');
  });

  it('counts the findings of each severity in the executive summary', () => {
    const summary = readSection(render(), 'executive-summary');

    expect(summary).toContain('<td><span class="badge badge-critical">Critical</span></td><td class="count">1</td>');
    expect(summary).toContain('<td><span class="badge badge-high">High</span></td><td class="count">0</td>');
  });

  it("states a retest's status and both severities, and gives a finding that the run resolved a card", () => {
    const earlierSeverity = { severity: 'high', likelihood: 3, impact: 2, condition: null } as const;
    const report = buildReportResult({
      findings: [buildReportFinding({ followUp: buildFollowUp({ earlierSeverity, regressed: true }) })],
      resolved: [buildResolvedFinding(), buildResolvedFinding({ id: 'R02', setByThisRun: false })],
    });

    const html = render(report);

    const summary = readSection(html, 'summary-of-findings');
    expect(summary).toContain('<td>Open (regression)</td>');
    expect(summary).toContain(
      '<span class="badge badge-high">High</span> → <span class="badge badge-medium">Medium</span>',
    );
    expect(summary).toContain('<td>Fixed</td><td><span class="badge badge-high">High</span> → —</td>');
    expect(summary).toContain('R02: The debug route is public');
    const cards = readSection(html, 'detailed-findings');
    expect(cards).toContain('<h3>Resolved in this retest</h3>');
    expect(cards).toContain('<h4>R01: The debug route is public</h4>');
    expect(cards).toContain('<p>The route is removed.</p>');
    expect(cards).not.toContain('<h4>R02');
  });

  it('states a held risk acceptance, and where a finding that was not retested was first reported', () => {
    const acceptance = {
      state: 'held',
      severity: 'medium',
      decidedBy: 'The CTO',
      decidedOn: '2026-11-02',
      runId: 'run-1',
      record: 'A01',
      draft: false,
    } as const;
    const report = buildReportResult({
      findings: [
        buildReportFinding({
          followUp: buildFollowUp({ status: 'not-retested', observedByLens: false, reason: 'Out of time', acceptance }),
        }),
      ],
    });

    const cards = readSection(render(report), 'detailed-findings');

    expect(cards).toContain('<dt>Risk acceptance</dt><dd>Accepted at medium by The CTO on 2026-11-02</dd>');
    expect(cards).toContain(
      `<dt>Location in the earlier review</dt><dd><code>app/accounts/route.ts:10-12</code> at commit <code>${'a'.repeat(12)}</code></dd>`,
    );
    expect(cards).toContain('<strong>Not retested</strong>: Out of time.');
    expect(cards).not.toContain('<dt>Location</dt>');
  });

  it('names the axes of the severity grid in words', () => {
    const scale = readSection(render(), 'severity-scale');

    expect(scale).toContain('<th colspan="3" scope="colgroup">Impact</th>');
    expect(scale).toContain('<th rowspan="3" scope="rowgroup">Likelihood</th>');
    expect(scale).not.toContain('\\');
  });

  it('does not contain internal process wording or an internal ID other than a finding', () => {
    const report = buildReportResult({
      findings: [
        buildReportFinding({ id: 'M03', severity: 'critical', likelihood: 3, impact: 3, questions: ['Q01'] }),
        buildReportFinding({
          text: null,
          condition: 'if the gateway is public',
          flaw: 'The handler skips the owner check.',
          sources: [{ reference: 'lens-a/F01', attackPath: 'Request the account by its ID.', fix: 'Check the owner.' }],
        }),
      ],
      questions: [{ id: 'Q01', question: 'Is the gateway public?', findings: ['M03'], effect: 'High when it is.' }],
      ratingRule: 'Rated as if the answer is the worse one.',
      limitations: {
        tools: [{ name: 'hadolint', status: 'not-run', reason: 'Not installed.', term: null }],
        other: [
          {
            id: 'L01',
            subject: 'Production settings',
            reason: 'The review could not see them.',
            term: null,
            origin: { kind: 'reviewer', reviewer: 'Ada', row: 'C01' },
            area: 'Infrastructure',
            findings: ['M01'],
            answeredBy: 'The platform team',
          },
        ],
        clientQuestions: [{ limit: 'L01', subject: 'Production settings', question: 'What is the session lifetime?' }],
      },
    });

    const text = readText(render(report));

    expect(text).not.toMatch(/\b(?:lens|batch|stage|refut|queue|brief)/i);
    expect(text).not.toMatch(/L[1-3]×I[1-3]/);
    expect(text).not.toMatch(/\b(?:[TLQUGC]\d{2,}|semgrep-\d+)\b/);
    expect(text).toContain('Question 1');
    expect(text).toContain('hadolint (not run)');
    expect(text).toContain('Request the account by its ID.');
  });

  it('shows raw HTML in a text as text, and drops a link that is neither a web nor a mail address', () => {
    const report = buildReportResult({
      summary: {
        overallRisk: 'none',
        text: 'See <script>alert(1)</script> and [the site](https://example.com) and [this](javascript:alert(1)).',
      },
      findings: [buildReportFinding({ text: null, flaw: 'The page echoes `<img onerror=x>` & more.' })],
    });

    const html = render(report);

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<a href="https://example.com">the site</a>');
    expect(html).toContain('<strong>Overall risk</strong>: None');
  });
});

// region | Helpers

/** Counts the occurrences of a string in a text. */
function countMatches(text: string, value: string): number {
  return text.split(value).length - 1;
}

/** Returns the HTML of the element whose ID is given, up to the element with the next ID. */
function readSection(html: string, id: string): string {
  const start = html.indexOf(`id="${id}"`);
  if (start === -1) throw new Error(`the deliverable has no element with the ID ${id}`);
  const rest = html.slice(start + 1);
  const end = rest.search(/ id="/);
  return end === -1 ? rest : rest.slice(0, end);
}

/** Returns the deliverable's text: its HTML without the stylesheet, the tags, and their attributes. */
function readText(html: string): string {
  return html.replace(/<style>[\s\S]*?<\/style>/, '').replaceAll(/<[^>]+>/g, ' ');
}

/** Renders the deliverable of a report, by default the fixture's, through a template, by default the library's. */
function render(report: ReportResult = buildReportResult(), template?: string): string {
  return renderDeliverable(report, {
    document: buildDocumentFacts(),
    template:
      template === undefined
        ? readReportTemplate(resolveReportTemplate('default'))
        : parseReportTemplate(template, 'report-template.md'),
    severityDefinitions: SEVERITY_DEFINITIONS,
  });
}

// endregion | Helpers

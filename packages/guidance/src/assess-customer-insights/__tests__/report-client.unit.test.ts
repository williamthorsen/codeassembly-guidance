import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { renderTokenDeclarations, TOKEN_NAMES } from '../../assess-usability/tokens.ts';
import { CLIENT_SCALE } from '../client-report.ts';
import { CLIENT_REPORT_STYLES } from '../client-report-styles.ts';
import { renderReport } from '../report.ts';
import { readRunRecord, writeJsonFile } from '../run-files.ts';
import { buildReportNotes } from '../test-utils/report-notes.ts';
import { confirmEveryFinding, makeReviewedRun } from '../test-utils/reviewed-run.ts';
import { buildFinding } from '../test-utils/run-fixture.ts';

const TEMPLATES = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/report-templates');
const BRIEF = path.join(TEMPLATES, '../brief.md');
const CLIENT_TEMPLATE = path.join(TEMPLATES, 'client.md');
const DEFAULT_TEMPLATE = path.join(TEMPLATES, 'default.md');
const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('renderReport with a client template', () => {
  it('writes client-report.html and leaves the internal report and its record entry as they are', () => {
    const runDir = makeConfirmedRun();
    const internal = renderReport({ runDir, templatePath: DEFAULT_TEMPLATE, briefPath: BRIEF, now: NOW });
    const before = { text: readFileSync(internal.path, 'utf8'), record: readRunRecord(runDir).report };

    const result = renderReport({ runDir, templatePath: CLIENT_TEMPLATE, briefPath: BRIEF, now: NOW });

    expect(internal.variant).toBe('default');
    expect(result).toEqual({
      path: path.join(runDir, 'client-report.html'),
      ranked: 2,
      rejected: 0,
      variant: 'client',
    });
    expect(readFileSync(internal.path, 'utf8')).toBe(before.text);
    expect(readRunRecord(runDir)).toMatchObject({
      report: before.record,
      clientReport: { path: result.path, template: CLIENT_TEMPLATE, renderedAt: NOW.toISOString() },
    });
  });

  it('shows each research question with its answer and its findings, and the rest as further observations', () => {
    const page = renderClientPage(makeConfirmedRun());
    const [questions = '', observations = ''] = page.split('<section class="observations">', 2);

    expect(questions).toContain('<h3>Why do customers leave?</h3>\n<p>Monthly customers leave sooner.</p>');
    expect(questions).toContain('<h3>Which feature keeps customers?</h3>\n<p>The data could not answer this.</p>');
    expect(countArticles(questions)).toBe(1);
    expect(observations).toContain('<h3>Further observations</h3>');
    expect(countArticles(observations)).toBe(1);
    expect(/<title>(.*)<\/title>/.exec(page)?.[1]).toBe('Customer-insights report');
  });

  it('shows a finding under its first question, and as a link under a later one', () => {
    const runDir = makeConfirmedRun();
    writeNotes(runDir, {
      researchQuestions: [
        { question: 'Why do customers leave?', answer: 'Monthly customers leave sooner.', findings: ['RC-F01'] },
        { question: 'Which plan retains?', answer: 'The annual plan.', findings: ['MP-F01', 'RC-F01'] },
      ],
    });

    const page = renderClientPage(runDir);

    expect(countArticles(page)).toBe(2);
    expect(page).not.toContain('Further observations');
    const second = page.slice(page.indexOf('<h3>Which plan retains?</h3>'));
    expect(second).toContain('<article class="box finding" id="finding-2">');
    expect(second).toContain(
      '<p class="basis">Also supports this answer:</p><ul><li><a href="#finding-1">Monthly plans churn faster than annual plans.</a></li></ul>',
    );
  });

  it('links each recommendation and open question to its findings by their claims', () => {
    const page = renderClientPage(makeConfirmedRun());

    expect(readSection(page, 'Recommendations')).toContain(
      '<li><p>Offer an annual plan at signup.</p>\n<p class="basis">Rests on:</p><ul><li><a href="#finding-1">Monthly plans churn faster than annual plans.</a></li></ul></li>',
    );
    expect(readSection(page, 'Recommendations')).toContain('<li><p>Ask for 12 months of data.</p>\n</li>');
    expect(readSection(page, 'What we need from you')).toContain('Does a trial count as a customer?');
    expect(readSection(page, 'What we need from you')).not.toContain('Which price did churned customers pay?');
    expect(readSection(page, 'What the data could not answer')).toContain(
      '<p>Which price did churned customers pay?</p>\n<p class="basis">Affects:</p>',
    );
    expect(readSection(page, 'Limitations of the study')).toContain('<li><p>The data covers six months.</p>\n</li>');
  });

  it("states what each finding's figure counts, its period, its two phrases, and its caveat when it has one", () => {
    const runDir = makeReviewedRun([
      buildFinding(),
      buildFinding({
        id: 'MP-F01',
        lens: 'Monetization and pricing',
        claim: 'Annual plans bring in most revenue.',
        metric: {
          name: 'monthly revenue',
          counts: 'amount',
          currency: 'USD',
          of: 'customers',
          window: { from: '2026-06-30', to: '2026-06-30' },
          value: '61%',
        },
        strength: 'weak',
        impact: { question: 'Pricing', level: 'low' },
      }),
    ]);
    confirmEveryFinding(runDir);

    const page = renderClientPage(runDir);
    const [first = '', second = ''] = listArticles(page);

    expect(first).toContain('<dt>Figure</dt><dd>six-month retention: 62% against 88%</dd>');
    expect(first).toContain('<dt>Counts</dt><dd>customers</dd>');
    expect(first).toContain('<dt>Period</dt><dd>2026-01-01 to 2026-06-30</dd>');
    expect(first).toContain('<dt>Evidence</dt><dd>Supported, with one caveat</dd>');
    expect(first).toContain('<dt>Bearing on the questions</dt><dd>Answers a research question</dd>');
    expect(first).toContain('<dt>Caveat</dt><dd><p>The window covers one season.</p>\n</dd>');
    expect(second).toContain('<dt>Counts</dt><dd>USD from customers</dd>');
    expect(second).toContain('<dt>Period</dt><dd>2026-06-30</dd>');
    expect(second).toContain('<dt>Evidence</dt><dd>Indicative only</dd>');
    expect(second).toContain('<dt>Bearing on the questions</dt><dd>Background</dd>');
    expect(second).not.toContain('<dt>Caveat</dt>');
  });

  it('defines every phrase of the scale in the appendix', () => {
    const appendix = readSection(renderClientPage(makeConfirmedRun()), 'Appendix');

    for (const { phrase, definition } of [
      ...Object.values(CLIENT_SCALE.strength),
      ...Object.values(CLIENT_SCALE.impact),
    ]) {
      expect(appendix).toContain(`<dt>${phrase}</dt><dd>${definition}</dd>`);
    }
  });

  it('defines a term in the first article that it names, and a term without findings in the appendix', () => {
    const runDir = makeConfirmedRun();
    writeNotes(runDir, {
      terms: [
        { term: 'live customers', definition: 'Accounts with an active subscription.', findings: ['MP-F01', 'RC-F01'] },
        { term: 'seat', definition: 'A team-member subscription.', findings: [] },
      ],
    });

    const page = renderClientPage(runDir);
    const [first = '', second = ''] = listArticles(page);

    expect(first).toContain('<dt>live customers</dt><dd><p>Accounts with an active subscription.</p>');
    expect(second).not.toContain('live customers');
    expect(page.split('live customers')).toHaveLength(2);
    expect(readSection(page, 'Appendix')).toContain('<dt>seat</dt><dd><p>A team-member subscription.</p>');
    expect(listArticles(page).join('')).not.toContain('<dt>seat</dt>');
  });

  it("shows a changed finding in the disposition's claim, meaning, strength, and impact alone", () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'RC-F01',
          disposition: 'changed',
          claim: 'Monthly customers leave sooner in their first year.',
          meaning: 'Of 100 monthly customers, 38 left within a year.',
          strength: 'strong',
          impact: 'medium',
          reason: 'The figures cover the first year only.',
          asRecommended: false,
        },
        { finding: 'MP-F01', disposition: 'rejected', reason: 'The window is one season.', asRecommended: true },
      ],
    });
    writeNotes(runDir, {}, ['RC-F01']);

    const page = renderClientPage(runDir);
    const [article = ''] = listArticles(page);

    expect(article).toContain(
      '<h4>Monthly customers leave sooner in their first year.</h4>\n<p>Of 100 monthly customers, 38 left within a year.</p>',
    );
    expect(article).toContain('<dd>Well supported</dd>');
    expect(article).toContain('<dd>Qualifies an answer</dd>');
    expect(page).not.toContain('Monthly plans churn faster than annual plans.');
    expect(page).not.toContain('62 still paid');
    expect(countArticles(page)).toBe(1);
    expect(page).not.toContain('The window is one season.');
    expect(page).not.toContain('The figures cover the first year only.');
  });

  it('leaves out the finding IDs, the lens names, the brief version, and the review', () => {
    const page = renderClientPage(makeConfirmedRun());

    for (const internal of [
      'RC-F01',
      'MP-F01',
      'Retention and churn',
      'Monetization and pricing',
      'Brief version',
      'Reviewer',
      'confirmed',
      'Checked.',
      'disputed',
      'Six months cannot separate a trend from the calendar.',
      'Ask for the same split over 12 months.',
      'RC-1-01',
      'Question log',
    ]) {
      expect(page, internal).not.toContain(internal);
    }
  });

  it('refuses a claim that contains a finding ID, without writing the page', () => {
    const runDir = makeReviewedRun([
      buildFinding(),
      buildFinding({ id: 'MP-F01', lens: 'Monetization and pricing', claim: 'Prices explain RC-F01.' }),
    ]);
    confirmEveryFinding(runDir);

    expect(() => renderClientPage(runDir)).toThrow(
      expect.objectContaining({ code: 'finding-id-in-text', message: expect.stringContaining('RC-F01') }),
    );
    expect(existsSync(path.join(runDir, 'client-report.html'))).toBe(false);
  });

  it("shows HTML in a notes text as text, and renders the notes' section that the template places", () => {
    const runDir = makeConfirmedRun();
    writeNotes(runDir, {
      executiveSummary: 'Annual plans <script>alert(1)</script> retain **better**.',
      sections: { method: 'We read the *billing* export.' },
    });
    const template = path.join(runDir, 'client-template.md');
    writeFileSync(
      template,
      `${readFileSync(CLIENT_TEMPLATE, 'utf8')}\n## Method\n\n<!-- report:section method -->\n\n<!-- report:section absent -->\n`,
    );

    expect(() => renderReport({ runDir, templatePath: template, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'missing-section' }),
    );

    writeFileSync(template, readFileSync(template, 'utf8').replace('<!-- report:section absent -->\n', ''));
    const page = readFileSync(
      renderReport({ runDir, templatePath: template, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(page).not.toContain('<script');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt; retain <strong>better</strong>.');
    expect(readSection(page, 'Method')).toContain('<p>We read the <em>billing</em> export.</p>');
  });

  it('refuses a notes section that the template does not place, without writing the page', () => {
    const runDir = makeConfirmedRun();
    writeNotes(runDir, { sections: { method: 'We read the billing export.' } });

    expect(() => renderReport({ runDir, templatePath: CLIENT_TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining('method') }),
    );
    expect(existsSync(path.join(runDir, 'client-report.html'))).toBe(false);
  });

  it("shows the study's period, its sources, and the date in the header", () => {
    const page = renderClientPage(makeConfirmedRun());

    expect(page).toMatch(/<dl class="meta"><div><dt>Period<\/dt><dd>[^<]+<\/dd><\/div><div><dt>Data sources<\/dt>/);
    expect(page).toContain('<dt>Prepared</dt><dd>18 Dec 2026</dd>');
  });
});

describe('renderReport with a template of the wrong variant', () => {
  it.each([
    ['a client template that places an internal block', 'client', 'question-log', 'default'],
    ['a default template that places a client block', 'default', 'client-findings', 'client'],
  ])('refuses %s', (_name, variant, block, other) => {
    const runDir = makeConfirmedRun();
    const template = path.join(runDir, 'template.md');
    const base = readFileSync(variant === 'client' ? CLIENT_TEMPLATE : DEFAULT_TEMPLATE, 'utf8');
    writeFileSync(template, `${base}\n<!-- report:${block} -->\n`.replace('<!-- report:question-log -->\n\n', ''));

    expect(() => renderReport({ runDir, templatePath: template, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({
        code: 'invalid-input',
        message: expect.stringContaining(`places "${block}", a block of the ${other} report`),
      }),
    );
  });

  it.each(['client-findings', 'client-terms'])('refuses a client template that does not place %s', (block) => {
    const runDir = makeConfirmedRun();
    const template = path.join(runDir, 'template.md');
    writeFileSync(template, readFileSync(CLIENT_TEMPLATE, 'utf8').replace(`<!-- report:${block} -->\n`, ''));

    expect(() => renderReport({ runDir, templatePath: template, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining(`does not place "${block}"`) }),
    );
  });
});

describe('CLIENT_REPORT_STYLES', () => {
  const print = /@media print \{([\s\S]*)\}\s*$/.exec(CLIENT_REPORT_STYLES)?.[1] ?? '';

  it('prints in the light theme and keeps a finding on one page', () => {
    expect(print).toContain(renderTokenDeclarations('light'));
    expect(print).toMatch(/\.finding, tr \{ break-inside: avoid; \}/);
  });

  it('reads only declared tokens and does not load any external resource', () => {
    const declared = new Set<string>([...TOKEN_NAMES, 'body', 'mono']);
    const read = CLIENT_REPORT_STYLES.matchAll(/var\(--ur-([\w-]+)\)/g)
      .map((match) => match[1] ?? '')
      .toArray();

    expect(read.filter((name) => !declared.has(name))).toEqual([]);
    expect(CLIENT_REPORT_STYLES).not.toMatch(/url\(|@import/);
  });

  it('is part of a page without a script', () => {
    expect(renderClientPage(makeConfirmedRun())).not.toContain('<script');
  });
});

// region | Helpers

/** Counts the finding articles of a piece of the page. */
function countArticles(html: string): number {
  return listArticles(html).length;
}

/** Returns each finding article of a piece of the page, in order. */
function listArticles(html: string): string[] {
  return html
    .matchAll(/<article class="box finding"[\s\S]*?<\/article>/g)
    .map((match) => match[0])
    .toArray();
}

/** Writes a reviewed run whose two findings, RC-F01 and MP-F01, the developer confirmed. */
function makeConfirmedRun(): string {
  const runDir = makeReviewedRun();
  confirmEveryFinding(runDir);
  return runDir;
}

/** Returns the page from an `<h2>` heading to the next one. */
function readSection(page: string, heading: string): string {
  const start = page.indexOf(`<h2>${heading}</h2>`);
  if (start === -1) throw new Error(`the page does not contain a "${heading}" section`);
  const end = page.indexOf('<h2>', start + 1);
  return end === -1 ? page.slice(start) : page.slice(start, end);
}

/** Renders the library's client template for a run and returns the page. */
function renderClientPage(runDir: string): string {
  return readFileSync(renderReport({ runDir, templatePath: CLIENT_TEMPLATE, briefPath: BRIEF, now: NOW }).path, 'utf8');
}

/** Writes report notes for the given findings, RC-F01 and MP-F01 by default, with the given fields replaced. */
function writeNotes(
  runDir: string,
  overrides: Parameters<typeof buildReportNotes>[1],
  findings: readonly string[] = ['RC-F01', 'MP-F01'],
): void {
  writeJsonFile(path.join(runDir, 'report-notes.json'), buildReportNotes(findings, overrides));
}

// endregion | Helpers

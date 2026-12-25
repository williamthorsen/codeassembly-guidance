import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { renderReport } from '../report.ts';
import { getFileSourceDir, writeJsonFile } from '../run-files.ts';
import { SOURCE_ID } from '../test-utils/prepared-source.ts';
import { buildReportNotes } from '../test-utils/report-notes.ts';
import { makeRunDir, writeInputs } from '../test-utils/run-fixture.ts';
import { buildThemes, makeRefutedThemedRun, writeThemes } from '../test-utils/themes-fixture.ts';

const DATA = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights');
const BRIEF = path.join(DATA, 'brief.md');
const CLIENT_TEMPLATE = path.join(DATA, 'report-templates/client.md');
const TEMPLATE = path.join(DATA, 'report-templates/default.md');
const NOW = new Date('2026-12-18T12:00:00.000Z');
const SECOND_EXCERPT = { finding: 'PN-F01', source: SOURCE_ID, theme: 'T01', conversation: 'C0002' };

describe('renderReport with theme evidence', () => {
  it("refuses to quote an excerpt before the dispositions record the developer's review", () => {
    const runDir = makeReportableRun(undefined);

    expect(() => render(runDir)).toThrow(expect.objectContaining({ code: 'excerpts-unreviewed' }));
  });

  it("refuses the client report as well before the dispositions record the developer's review", () => {
    const runDir = makeReportableRun(undefined);

    expect(() => renderReport({ runDir, templatePath: CLIENT_TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'excerpts-unreviewed' }),
    );
  });

  it('renders the client report of a themed run without an excerpt', () => {
    const runDir = makeReportableRun([]);

    const result = renderReport({ runDir, templatePath: CLIENT_TEMPLATE, briefPath: BRIEF, now: NOW });

    expect(readFileSync(result.path, 'utf8')).not.toContain('shows the wrong total');
  });

  it('quotes the kept excerpts and leaves out the one that the review removed', () => {
    const runDir = makeReportableRun([SECOND_EXCERPT]);

    const report = render(runDir);

    expect(report).toContain('  > shows the wrong total (intercom T01, C0001)');
    expect(report).not.toContain('the invoice total is wrong again');
  });

  it('quotes an excerpt of several paragraphs on one line, inside its block quote', () => {
    const runDir = makeReportableRun([], undefined, 'the invoice total\n\n- is wrong again');

    expect(render(runDir)).toContain('  > the invoice total - is wrong again (intercom T01, C0002)\n');
  });

  it("states a theme's count against the customer conversations when every excerpt is removed", () => {
    const runDir = makeReportableRun([{ ...SECOND_EXCERPT, conversation: 'C0001' }, SECOND_EXCERPT]);

    const report = render(runDir);

    expect(report).toContain(
      '- **Evidence**: Invoice errors (intercom T01): 12 of 48 customer conversations (25%)\n- **Evidence strength**',
    );
  });

  it('refuses a report note that contains an email, without printing the address', () => {
    const runDir = makeReportableRun([]);
    const notes = buildReportNotes(['PN-F01'], { executiveSummary: 'Ask marigold@example.org about invoices.' });
    writeJsonFile(path.join(runDir, 'report-notes.json'), notes);

    expect(() => render(runDir)).toThrow(
      expect.objectContaining({
        code: 'personal-data',
        message: 'report-notes.json executiveSummary matches the personal-data class email',
      }),
    );
  });

  it('refuses a disposition reason that contains an email', () => {
    const runDir = makeReportableRun([], 'Confirmed by marigold@example.org.');

    expect(() => render(runDir)).toThrow(expect.objectContaining({ code: 'personal-data' }));
  });

  it('refuses a theme that a later tally removed from the theme file', () => {
    const runDir = makeReportableRun([]);
    writeThemes(runDir, buildThemes({ themes: [] }));

    expect(() => render(runDir)).toThrow(expect.objectContaining({ code: 'unknown-theme' }));
  });
});

describe('the coded-themes block', () => {
  it('states the window, the sample, the base, and every theme by feature area', () => {
    const block = readCodedThemes(render(makeReportableRun([])));

    expect(block).toContain('From 2026-03-01 to 2026-03-31, the source contains 60 conversations');
    expect(block).toContain('Every conversation of the window was coded.');
    expect(block).toContain('The remaining 48 customer conversations are the base of every count');
    expect(block).toContain('| Billing | T01: Invoice errors | problem | 12 | 25% | 1 |');
    expect(block).toContain('| Outside the listed areas | T03: Dark mode | request | 3 | 6.3% | 1 |');
  });

  it('describes the agreement as agreement between two model passes', () => {
    const block = readCodedThemes(render(makeReportableRun([])));

    expect(block).toContain('agreement between two model passes that applied the codebook independently');
    expect(block).toContain('not agreement between human raters');
    expect(block).toContain('- Whether a conversation is a customer conversation: agreement 96%, kappa 0.86');
  });

  it('states how a stratified sample was drawn, and a kappa that cannot be computed', () => {
    const runDir = makeReportableRun([]);
    const themes = buildThemes();
    writeThemes(runDir, {
      ...themes,
      population: 400,
      sample: { size: 60, method: 'stratified-by-month' },
      agreement: { ...themes.agreement, overall: { ...themes.agreement.overall, kappa: null } },
    });

    const block = readCodedThemes(render(runDir));

    expect(block).toContain('A sample of 60 conversations was coded, drawn per calendar month in proportion');
    expect(block).toContain('kappa not computable');
  });

  it('refuses a themed source whose preparation is absent', () => {
    const runDir = makeReportableRun([]);
    rmSync(path.join(getFileSourceDir(runDir, SOURCE_ID), 'preparation.json'));

    expect(() => render(runDir)).toThrow(expect.objectContaining({ code: 'missing-conversations' }));
  });

  it('says so when the run does not contain a coded support source', () => {
    const runDir = makeRunDir();
    writeInputs(runDir);
    writeJsonFile(path.join(runDir, 'findings.json'), { findings: [] });
    writeJsonFile(path.join(runDir, 'refutation.json'), { refutations: [] });
    writeJsonFile(path.join(runDir, 'dispositions.json'), { reviewer: 'Robin', dispositions: [] });
    writeJsonFile(path.join(runDir, 'report-notes.json'), buildReportNotes([]));

    expect(readCodedThemes(render(runDir))).toBe('The run does not contain a support source with coded themes.');
  });
});

// region | Helpers

/**
 * Creates a themed run that is ready to report: its one finding confirmed, with the excerpt review that removes
 * `removed`, or without a review when `removed` is undefined. `secondExcerpt` replaces the text of the second excerpt.
 */
function makeReportableRun(
  removed: Array<typeof SECOND_EXCERPT> | undefined,
  reason = 'Matches the support inbox.',
  secondExcerpt?: string,
): string {
  const runDir = makeRefutedThemedRun(secondExcerpt);
  writeJsonFile(path.join(runDir, 'dispositions.json'), {
    reviewer: 'Robin',
    ...(removed !== undefined && { excerptReview: { removed } }),
    dispositions: [{ finding: 'PN-F01', disposition: 'confirmed', reason, asRecommended: true }],
  });
  writeJsonFile(path.join(runDir, 'report-notes.json'), buildReportNotes(['PN-F01']));
  return runDir;
}

/** Returns the body of the report's section on how the support conversations were coded. */
function readCodedThemes(report: string): string {
  const heading = '### How the support conversations were coded\n\n';
  const start = report.indexOf(heading);
  if (start === -1) throw new Error('the report does not contain the coded-themes section');
  const body = report.slice(start + heading.length);
  return body.slice(0, body.indexOf('\n### ')).trim();
}

/** Renders the run's report with the default template and returns its text. */
function render(runDir: string): string {
  return readFileSync(renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path, 'utf8');
}

// endregion | Helpers

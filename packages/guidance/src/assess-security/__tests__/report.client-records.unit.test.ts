import { describe, expect, it } from 'vitest';

import type { ReportNotes } from '../report-input-schemas.ts';
import { ADDED_LIMIT, ADDING_REVIEWER } from '../test-utils/build-added-run.ts';
import { buildDocumentFacts } from '../test-utils/build-report-notes.ts';
import { readReport } from '../test-utils/read-run-file.ts';
import { report, ruleRun, writeLimits, writeTemplate } from '../test-utils/report-fixtures.ts';

/** The theme of M01, a high finding that `DISPOSITIONS` leaves. */
const TOKEN_THEME = {
  id: 'T01',
  rootCause: 'Tokens are trusted without a check',
  findings: ['M01'],
  fix: 'Verify each token.',
};

/** The theme of M03, a critical finding that `DISPOSITIONS` leaves. */
const OWNER_THEME = {
  id: 'T02',
  rootCause: 'Handlers skip the owner check',
  findings: ['M03'],
  fix: 'Check the owner.',
};

const THEMES = [TOKEN_THEME, OWNER_THEME];

/** A limit that the run states, of the application, on which M03 depends. */
const DYNAMIC_LIMIT = {
  subject: 'Dynamic testing',
  reason: 'The review read the code and did not run it.',
  term: null,
  area: 'Application',
  findings: ['M03'],
  answeredBy: 'The QA lead',
};

/** A limit that the run states, of the infrastructure, on which no finding depends. */
const CLOUD_LIMIT = {
  subject: 'Cloud configuration',
  reason: 'The hosting configuration was outside the scope.',
  term: 'SOW 2.1',
  area: 'Infrastructure',
  findings: [],
  answeredBy: 'The hosting provider',
};

/** The client-facing fields of the limit L01 that the reviewer recorded, with a reason in the client's terms. */
const RECORDED_ENTRY = {
  limit: 'L01',
  area: 'Application',
  reason: 'Production sets the session lifetime, which the review could not see.',
  findings: ['M01'],
  answeredBy: 'The platform team',
};

const { limit: _limit, ...RECORDED_CLIENT_FIELDS } = RECORDED_ENTRY;

/** The limit L01, as `add` records it. */
const RECORDED_LIMIT = { id: 'L01', ...ADDED_LIMIT, reviewer: ADDING_REVIEWER, round: 1 };

describe('report with themes', () => {
  it("lists a theme's findings in the report's order, and takes its severity from the highest of them", () => {
    const runDir = ruleRun(27, { themes: [{ ...TOKEN_THEME, findings: ['M01', 'M03'] }] });

    expect(report(runDir)).toMatchObject({
      ok: true,
      themes: [{ id: 'T01', findings: ['M03', 'M01'], severity: 'critical' }],
    });
  });

  it("renders the themes by their highest severity in the default template's themes section", () => {
    const runDir = ruleRun(27, { themes: THEMES });
    report(runDir);

    const section = readSection(readReport(runDir), '## Themes');
    expect(section).toBe(
      [
        '- **T02**, critical: Handlers skip the owner check.',
        '  - Findings: M03: M03 for the client',
        '  - Fix: Check the owner.',
        '- **T01**, high: Tokens are trusted without a check.',
        '  - Findings: M01: M01 for the client',
        '  - Fix: Verify each token.',
      ].join('\n'),
    );
  });

  it.each<[string, Partial<ReportNotes>, string]>([
    ['notes without themes', {}, 'the report notes have no themes'],
    ['a final finding in no theme', { themes: [TOKEN_THEME] }, 'no theme lists the final findings M03'],
  ])('refuses %s in a run begun under brief 27', (_label, notes, message) => {
    const runDir = ruleRun(27, notes);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'invalid-input', message });
  });

  it('refuses a theme that names a row that is not a final finding, in a run begun under brief 26', () => {
    const runDir = ruleRun(26, { themes: [{ ...TOKEN_THEME, findings: ['M01', 'M02'] }] });

    expect(report(runDir)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: 'the themes name rows that are not final findings: M02',
    });
  });

  it('renders a run begun under brief 26 without themes', () => {
    const runDir = ruleRun(26, {});

    expect(report(runDir)).toMatchObject({ ok: true, themes: [] });
    expect(readSection(readReport(runDir), '## Themes')).toBe('None.');
  });
});

describe('report with the document of the cover', () => {
  it('returns the document of a run begun under brief 28', () => {
    const document = buildDocumentFacts();
    const runDir = ruleRun(28, { themes: THEMES, document });

    expect(report(runDir)).toMatchObject({ ok: true, document });
  });

  it('refuses notes without a document in a run begun under brief 28', () => {
    const runDir = ruleRun(28, { themes: THEMES });

    expect(report(runDir)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: "the report notes have no document, which states the deliverable's cover",
    });
  });

  it('returns a report without a document for a run begun under brief 27 whose notes lack one', () => {
    const runDir = ruleRun(27, { themes: THEMES });

    const result = report(runDir);

    expect(result.ok).toBe(true);
    expect(result['document']).toBeUndefined();
  });

  it.each([
    ['a date that is not an ISO date', { date: '3 March 2026' }, 'document.date'],
    ['an empty document-control table', { history: [] }, 'document.history'],
  ])('refuses %s', (_label, fields, field) => {
    const runDir = ruleRun(28, { themes: THEMES, document: buildDocumentFacts(fields) });

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain(field);
  });
});

describe('report with client-facing limits', () => {
  it("groups the limits by area, in order of first appearance, the run's before the reviewer's", () => {
    const runDir = ruleLimitsRun({ other: [DYNAMIC_LIMIT, CLOUD_LIMIT], recorded: [RECORDED_ENTRY] });

    expect(report(runDir)).toMatchObject({
      ok: true,
      limitations: {
        other: [
          { id: null, ...DYNAMIC_LIMIT },
          { id: null, ...CLOUD_LIMIT },
          { id: 'L01', subject: ADDED_LIMIT.subject, ...RECORDED_CLIENT_FIELDS },
        ],
      },
    });
    const section = readSection(readReport(runDir), '## Assumptions, limitations, and open questions');
    const header = '| Limit | Reason | Findings that depend on it | Who can answer it | Engagement term | Origin |';
    expect(section).toContain(
      [
        '*Application*:',
        '',
        header,
        '| --- | --- | --- | --- | --- | --- |',
        `| Dynamic testing | ${DYNAMIC_LIMIT.reason} | M03 | The QA lead | — | the run |`,
        `| L01: ${ADDED_LIMIT.subject} | ${RECORDED_ENTRY.reason} | M01 | The platform team | — | the reviewer, ${ADDING_REVIEWER}, reading C01 |`,
        '',
        '*Infrastructure*:',
        '',
        header,
      ].join('\n'),
    );
    expect(section).toContain(
      `| Cloud configuration | ${CLOUD_LIMIT.reason} | — | The hosting provider | SOW 2.1 | the run |`,
    );
  });

  it('states the dependent findings and who can answer each limit on its line in the condensed form', () => {
    const runDir = ruleLimitsRun({ other: [DYNAMIC_LIMIT, CLOUD_LIMIT], recorded: [RECORDED_ENTRY] });
    const template = writeTemplate(
      [
        '---',
        'variant: default',
        '---',
        '',
        '<!-- report:limitations condensed -->',
        '',
        '<!-- report:detailed-findings -->',
      ].join('\n'),
    );

    report(runDir, { template });

    const markdown = readReport(runDir);
    expect(markdown).toContain(
      `- Dynamic testing: ${DYNAMIC_LIMIT.reason} Depends on: M03. Answered by: The QA lead. Origin: the run.`,
    );
    expect(markdown).toContain(
      `- Cloud configuration: ${CLOUD_LIMIT.reason} Answered by: The hosting provider. Engagement term: SOW 2.1. Origin: the run.`,
    );
  });

  it.each<[string, Partial<ReportNotes['limitations']>, string]>([
    [
      'a limit without its client-facing fields',
      { other: [{ subject: 'Dynamic testing', reason: 'Code only.', term: null }], recorded: [RECORDED_ENTRY] },
      'limits without an area, findings, and who can answer them: Dynamic testing',
    ],
    [
      'a recorded limit without its entry',
      { other: [DYNAMIC_LIMIT], recorded: [] },
      'the report notes do not state an area, findings, and who can answer the recorded limits L01',
    ],
    [
      'an entry for a limit that the run did not record',
      { other: [], recorded: [RECORDED_ENTRY, { ...RECORDED_ENTRY, limit: 'L02' }] },
      'the run did not record the limits L02',
    ],
    [
      'a limit that names a row that is not a final finding',
      { other: [{ ...DYNAMIC_LIMIT, findings: ['M02'] }], recorded: [RECORDED_ENTRY] },
      'the limits name rows that are not final findings: M02',
    ],
  ])('refuses %s in a run begun under brief 27', (_label, limitations, message) => {
    const runDir = ruleLimitsRun(limitations);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'invalid-input', message });
  });

  it('renders the limits of a run begun under brief 26 without areas or the client-facing columns', () => {
    const runDir = ruleRun(26, {
      limitations: { tools: [], other: [{ subject: 'Dynamic testing', reason: 'Code only.', term: null }] },
    });
    writeLimits(runDir, [RECORDED_LIMIT]);

    expect(report(runDir)).toMatchObject({ ok: true });
    const markdown = readReport(runDir);
    expect(markdown).toContain('| Test or limit | Reason | Engagement term | Origin |\n');
    expect(markdown).not.toContain('Who can answer it');
  });
});

// region | Helpers

/** Returns the text of a report's section under the heading, up to the next heading of its level. */
function readSection(markdown: string, heading: string): string {
  const start = markdown.indexOf(`${heading}\n`);
  const rest = markdown.slice(start + heading.length + 1);
  const end = rest.search(/^## /m);
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

/**
 * Queues and rules on a run begun under brief 27 with `ruleRun`, with notes that contain `THEMES` and the limitations
 * given, and records the reviewer's limit `RECORDED_LIMIT`.
 */
function ruleLimitsRun(limitations: Partial<ReportNotes['limitations']>): string {
  const runDir = ruleRun(27, { themes: THEMES, limitations: { tools: [], other: [], ...limitations } });
  writeLimits(runDir, [RECORDED_LIMIT]);
  return runDir;
}

// endregion | Helpers

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import type { RecordedLimit } from '../merge-schemas.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { ADDED_LIMIT, ADDING_REVIEWER } from '../test-utils/build-added-run.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';
import { readReport } from '../test-utils/read-run-file.ts';
import { DISPOSITIONS, queueRun, report, writeDispositions, writeTemplate } from '../test-utils/report-fixtures.ts';

const CONDITION = 'when the victim is an admin';

/** M03 changed to a severity that depends on a condition. */
const CONDITIONAL_M03 = { ...DISPOSITIONS[2], likelihood: 2, impact: 3, condition: CONDITION };

const QUESTION = {
  id: 'Q01',
  question: 'Can an ordinary user reach the admin console?',
  findings: ['M03'],
  effect: 'Likelihood rises from 2 to 3, and M03 becomes critical.',
};

/** The default template's level-2 headings, in order. */
const DEFAULT_HEADINGS = [
  '## Executive summary',
  '## Themes',
  '## Scope and method',
  '## Assumptions, limitations, and open questions',
  '## Summary of findings',
  '## Detailed findings',
  '## Recommendations',
  '## Disclaimer',
  '## Appendices',
];

describe('report', () => {
  it("renders the default template's ten sections in order, and records the template and the notes", () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    const result = report(runDir);

    expect(result).toMatchObject({
      purpose: 'rehearsal',
      deliverable: false,
      readingDepth: { depth: 'full', reason: null },
      template: { variant: 'default' },
      findings: [
        {
          id: 'M03',
          label: 'OWASP Top 10:2025',
          entry: 'A01',
          entryName: 'Broken Access Control',
          severity: 'critical',
        },
        { id: 'M01', label: 'Supplementary', entry: 'S07', entryName: 'Self-contained tokens', severity: 'high' },
      ],
      matrix: { '2x3': ['M01'], '3x3': ['M03'], '1x3': [] },
      coverage: {
        counts: { readableFiles: 4, filesRead: 3 },
        complete: false,
        groups: [{ id: 'G01', directory: 'scripts', count: 1, unreadReason: 'Out of time.' }],
      },
      omittedBlocks: [],
    });
    expect(result).toMatchObject({
      findings: [{ sources: [{ reference: 'supplementary/F01' }, { reference: 'top10/F01' }] }, {}],
    });
    expect(readRunRecord(runDir).report).toMatchObject({
      template: resolveReportTemplate('default'),
      notes: 'report-notes.json',
    });
    const markdown = readReport(runDir);
    const lines = markdown.split('\n');
    expect(lines[0]).toBe('# Security review report');
    expect(lines.filter((line) => line.startsWith('## '))).toEqual(DEFAULT_HEADINGS);
    expect(lines.filter((line) => line.startsWith('### '))).toEqual([
      '### M03: A01 Broken Access Control',
      '### M01: S07 Self-contained tokens',
      '### Severity scale',
      '### Risk matrix',
      '### Dismissed leads',
      '### Untraced flows',
      '### Coverage groups',
      '### Other queue items, as disposed',
    ]);
    expect(markdown.indexOf('This report covers commit')).toBeLessThan(markdown.indexOf('## Executive summary'));
    expect(markdown).toContain('for a rehearsal. It records data about the procedure and is not deliverable.');
    expect(markdown).toContain('**Overall risk**: High.');
    expect(markdown).toContain('- M03: A01 Broken Access Control, critical');
    expect(markdown).toContain(
      '| M03 | OWASP Top 10:2025 A01: Broken Access Control | critical (L3×I3) | app/server.ts:10-12 (+1) |',
    );
    expect(markdown).toContain('| **High (3)** |  |  | M03 |');
    expect(markdown).toContain('| **High (3)** | 3 medium | 6 high | 9 critical |');
    expect(markdown).toContain('- High: An unauthenticated actor can reach it without preconditions.');
    expect(markdown).toContain('| G01 | scripts | 1 | confirmed | Build scripts do not ship. |');
    expect(markdown).toContain(
      '| M02 | OWASP Top 10:2025 A05 at app/db.ts:3 | rejected | The refuter is right. | Ada |',
    );
    expect(markdown).toContain(
      '| semgrep-01 | semgrep rule at app/server.ts:1 | top10: The input is a constant. | confirmed | A constant. | Ada |',
    );
    expect(markdown).toContain('| U01 | app/queue.ts:8: The job leaves the process. | M03 |');
    expect(markdown).toContain('This report records a point-in-time, time-boxed, best-effort review');
  });

  it('gives each detailed finding its description, attack path, fix, and references, the source alone without CWEs', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({
      findings: [
        { id: 'M03', references: expect.arrayContaining(['https://top10.owasp.org/2025/', 'CWE-22', 'CWE-862']) },
        {
          id: 'M01',
          references: [
            'https://github.com/OWASP/ASVS/tree/v5.0.0',
            'https://cwe.mitre.org/top25/archive/2025/2025_cwe_top25.html',
          ],
        },
      ],
    });
    const markdown = readReport(runDir);
    const m03 = markdown.slice(markdown.indexOf('### M03'), markdown.indexOf('### M01'));
    expect(m03).toContain('- **Severity**: critical, likelihood 3 × impact 3');
    expect(m03).toContain(
      '- **Locations**: `app/server.ts:10-12` (top10/F01); `app/server.ts:11-14` (supplementary/F01)',
    );
    expect(m03).toContain('**Description**: The handler returns any account without checking its owner.');
    expect(m03).toContain('**Attack path**:\n\nAn authenticated user requests another account by ID.');
    expect(m03).toContain('**Fix**:\n\nCheck that the account belongs to the session user.');
    expect(m03).toContain('- https://top10.owasp.org/2025/\n- CWE-22');
    expect(m03).not.toContain('Depends on');
  });

  it('reports a first review without resolved findings, and without a follow-up on any finding', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    const result = report(runDir);

    expect(result).toMatchObject({ ok: true, resolved: [] });
    expect(result).toMatchObject({ findings: expect.arrayContaining([expect.objectContaining({ followUp: null })]) });
  });

  it('orders the summary of findings by severity, then likelihood, both highest first', () => {
    const runDir = queueRun();
    writeDispositions(runDir, [
      DISPOSITIONS[0] ?? {},
      { row: 'M02', disposition: 'confirmed', reason: 'Concatenated.' },
      { ...DISPOSITIONS[2], likelihood: 3, impact: 1 },
      ...DISPOSITIONS.slice(3),
    ]);

    const result = report(runDir);

    expect(result).toMatchObject({
      findings: [
        { id: 'M01', severity: 'high' },
        { id: 'M03', severity: 'medium', likelihood: 3 },
        { id: 'M02', severity: 'medium', likelihood: 1 },
      ],
    });
  });

  it('states a conditional finding once, as an open question that the finding cites', () => {
    const runDir = queueRun({
      notes: buildReportNotes({ questions: [QUESTION], ratingRule: 'Rate on the likelier answer.' }),
    });
    writeDispositions(runDir, [...DISPOSITIONS.slice(0, 2), CONDITIONAL_M03, ...DISPOSITIONS.slice(3)]);

    expect(report(runDir)).toMatchObject({
      ok: true,
      findings: [
        { id: 'M01', questions: [] },
        { id: 'M03', questions: ['Q01'] },
      ],
      questions: [QUESTION],
    });
    const markdown = readReport(runDir);
    expect(markdown).not.toContain(CONDITION);
    expect(markdown.split(QUESTION.question)).toHaveLength(2);
    expect(markdown).toContain('- **Depends on**: Q01');
    expect(markdown).toContain(`- **Q01**: ${QUESTION.question}\n  - Findings: M03\n  - Effect: ${QUESTION.effect}`);
    expect(markdown).toContain('**Rating rule**: Rate on the likelier answer.');
    expect(markdown).toContain('| Item | Category | Severity | Location | Open questions |');
  });

  it('lists each tool not run with its reason and the term that excluded it, and each other limit', () => {
    const runDir = queueRun({
      notes: buildReportNotes({
        limitations: {
          tools: [{ name: 'osv-scanner', reason: null, term: 'SOW 3.1' }],
          other: [{ subject: 'Dynamic testing', reason: 'The engagement covers code only.', term: 'SOW 2.4' }],
        },
      }),
    });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({
      limitations: {
        tools: [{ name: 'osv-scanner', status: 'not-run', reason: 'The scope has no lockfile.', term: 'SOW 3.1' }],
      },
    });
    const markdown = readReport(runDir);
    expect(markdown).toContain('| osv-scanner (not-run) | The scope has no lockfile. | SOW 3.1 |');
    expect(markdown).toContain('| Dynamic testing | The engagement covers code only. | SOW 2.4 |');
  });

  it('lists each limit that the reviewer recorded with its origin, and each question for the client', () => {
    const runDir = queueRun({
      notes: buildReportNotes({
        limitations: {
          tools: [],
          other: [{ subject: 'Dynamic testing', reason: 'The engagement covers code only.', term: 'SOW 2.4' }],
        },
      }),
    });
    writeDispositions(runDir, DISPOSITIONS);
    writeLimits(runDir, [
      { id: 'L01', ...ADDED_LIMIT, reviewer: ADDING_REVIEWER, round: 1 },
      { id: 'L02', subject: 'The CDN headers', reason: 'Set outside the repository.', reviewer: 'Bo', round: 2 },
    ]);

    expect(report(runDir)).toMatchObject({
      limitations: {
        other: [
          { id: null, subject: 'Dynamic testing', origin: { kind: 'run' } },
          { id: 'L01', origin: { kind: 'reviewer', reviewer: ADDING_REVIEWER, row: 'C01' } },
          { id: 'L02', origin: { kind: 'reviewer', reviewer: 'Bo', row: null } },
        ],
        clientQuestions: [{ limit: 'L01', subject: ADDED_LIMIT.subject, question: ADDED_LIMIT.question }],
      },
    });
    const markdown = readReport(runDir);
    expect(markdown).toContain('| Test or limit | Reason | Engagement term | Origin |');
    expect(markdown).toContain('| Dynamic testing | The engagement covers code only. | SOW 2.4 | the run |');
    expect(markdown).toContain(
      `| L01: ${ADDED_LIMIT.subject} | ${ADDED_LIMIT.reason} | — | the reviewer, ${ADDING_REVIEWER}, reading C01 |`,
    );
    expect(markdown).toContain('| L02: The CDN headers | Set outside the repository. | — | the reviewer, Bo |');
    expect(markdown).toContain(
      `**Questions for the client**:\n\n- **L01** (${ADDED_LIMIT.subject}): ${ADDED_LIMIT.question}`,
    );
    expect(markdown).toContain('| Row | Path | Reviewed by a person | Not yet reviewed by a person |');
  });

  it('states the origin and the questions in the condensed limitations of the interim template', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    writeLimits(runDir, [{ id: 'L01', ...ADDED_LIMIT, reviewer: ADDING_REVIEWER, round: 1 }]);

    expect(report(runDir, { template: resolveReportTemplate('interim') })).toMatchObject({ ok: true });

    const markdown = readReport(runDir);
    expect(markdown).toContain(
      `- L01: ${ADDED_LIMIT.subject}: ${ADDED_LIMIT.reason} Origin: the reviewer, ${ADDING_REVIEWER}, reading C01.`,
    );
    expect(markdown).toContain(`- **L01** (${ADDED_LIMIT.subject}): ${ADDED_LIMIT.question}`);
  });

  it('leaves the origin column and the questions out without reviewer limits', () => {
    const runDir = queueRun({
      notes: buildReportNotes({
        limitations: { tools: [], other: [{ subject: 'Dynamic testing', reason: 'Code only.', term: null }] },
      }),
    });
    writeDispositions(runDir, DISPOSITIONS);
    writeLimits(runDir, []);

    report(runDir);

    const markdown = readReport(runDir);
    expect(markdown).toContain('| Test or limit | Reason | Engagement term |\n');
    expect(markdown).not.toContain('Questions for the client');
  });

  it.each([
    ['a conditional finding that no question lists', buildReportNotes(), 'M03'],
    [
      'a question that names a row that is not a final finding',
      buildReportNotes({ questions: [{ ...QUESTION, findings: ['M03', 'M02'] }], ratingRule: 'Rule.' }),
      'M02',
    ],
    [
      'a note on a tool that the baseline does not contain',
      buildReportNotes({
        questions: [QUESTION],
        ratingRule: 'Rule.',
        limitations: { tools: [{ name: 'trivy', reason: null, term: null }], other: [] },
      }),
      'trivy',
    ],
    [
      'a section that the template does not place',
      buildReportNotes({
        questions: [QUESTION],
        ratingRule: 'Rule.',
        sections: [{ key: 'cvss-scores', term: 'SOW 4.2', text: 'Scores.' }],
      }),
      'cvss-scores',
    ],
  ])('refuses notes with %s, naming it', (_label, notes, named) => {
    const runDir = queueRun({ notes });
    writeDispositions(runDir, [...DISPOSITIONS.slice(0, 2), CONDITIONAL_M03, ...DISPOSITIONS.slice(3)]);

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain(named);
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });

  it('renders the interim template with a preliminary header and condensed scope, limitations, and severity key', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    const result = report(runDir, { template: resolveReportTemplate('interim') });

    expect(result).toMatchObject({
      ok: true,
      template: { variant: 'interim' },
      omittedBlocks: [],
    });
    const markdown = readReport(runDir);
    expect(markdown.split('\n').filter((line) => line.startsWith('## '))).toEqual([
      '## Scope, method, and limitations',
      '## Severity key',
      '## Summary of findings',
      '## Detailed findings',
    ]);
    expect(markdown).toContain('This is a preliminary findings list, delivered before a retest');
    expect(markdown).toContain('- **Lenses**: Supplementary ASVS 5.0.0; CWE Top 25 2025; OWASP Top 10 2025');
    expect(markdown).toContain('- osv-scanner (not-run): The scope has no lockfile.');
    expect(markdown).toContain('| **High (3)** | 3 medium | 6 high | 9 critical |');
    expect(markdown).not.toContain('**Likelihood**:');
  });

  it("renders a derived template's sections and condensed findings, with the full entries after them", () => {
    const runDir = queueRun({
      notes: buildReportNotes({ sections: [{ key: 'cvss-scores', term: 'SOW 4.2', text: 'Scores follow CVSS 4.0.' }] }),
    });
    writeDispositions(runDir, DISPOSITIONS);
    const template = writeTemplate(
      [
        '---',
        'variant: default',
        '---',
        '',
        '# Findings for the client',
        '',
        '<!-- report:header -->',
        '',
        '## Findings',
        '',
        '<!-- report:detailed-findings condensed -->',
        '',
        '## Scoring',
        '',
        '<!-- report:section cvss-scores -->',
        '',
        '## Appendix: full findings',
        '',
        '<!-- report:detailed-findings -->',
      ].join('\n'),
    );

    const result = report(runDir, { template });

    expect(result).toMatchObject({
      ok: true,
      sections: [{ key: 'cvss-scores', term: 'SOW 4.2' }],
      omittedBlocks: expect.arrayContaining(['executive-summary', 'limitations', 'summary-of-findings']),
    });
    const markdown = readReport(runDir);
    expect(markdown).toContain('## Scoring\n\nScores follow CVSS 4.0.\n');
    expect(markdown).toContain(
      '- **M03** A01 Broken Access Control, critical (L3×I3), `app/server.ts:10-12 (+1)`: The handler returns any account without checking its owner. **Fix**: Check that the account belongs to the session user. The attack path, the references, and the open questions are under "M03: A01 Broken Access Control".',
    );
    expect(markdown.indexOf('- **M03**')).toBeLessThan(markdown.indexOf('### M03: A01 Broken Access Control'));
  });

  it('lists as omitted only the blocks that a derived template drops from the template of its variant', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    const interim = readFileSync(resolveReportTemplate('interim'), 'utf8');
    const template = writeTemplate(interim.replace('<!-- report:severity-scale condensed -->\n', ''));

    expect(report(runDir, { template })).toMatchObject({
      ok: true,
      template: { variant: 'interim' },
      omittedBlocks: ['severity-scale'],
    });
  });

  it.each([
    [
      'a section that the notes do not contain',
      '<!-- report:section cvss-scores -->\n\n<!-- report:limitations -->',
      'cvss-scores',
    ],
    ['the detailed findings without the limitations', '<!-- report:detailed-findings -->', 'detailed-findings'],
    ['the summary of findings without the limitations', '<!-- report:summary-of-findings -->', 'summary-of-findings'],
  ])('refuses a template with %s', (_label, directives, named) => {
    const runDir = queueRun({ notes: buildReportNotes({ questions: [QUESTION], ratingRule: 'Rule.' }) });
    writeDispositions(runDir, [...DISPOSITIONS.slice(0, 2), CONDITIONAL_M03, ...DISPOSITIONS.slice(3)]);
    const template = writeTemplate(`# Report\n\n${directives}\n`);

    const result = report(runDir, { template });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain(named);
  });

  it('renders the new report for a run that finished stage 5 under brief version 10', () => {
    const runDir = queueRun({ briefVersion: 10 });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: true, briefVersion: 10 });
    expect(readReport(runDir)).toContain('under version 10 of the security-review brief');
  });

  it.each([
    ['a lens file that is missing beside the brief', { lenses: false }, 'missing-lens', 'lenses/'],
    ['a brief without a severity scale', { severityScale: false }, 'invalid-input', 'Severity scale'],
  ])('refuses %s, naming it', (_label, copy, error, named) => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    const result = report(runDir, { brief: copyBrief(copy) });

    expect(result).toMatchObject({ ok: false, error });
    expect(result.ok ? '' : result.message).toContain(named);
  });

  it('keeps the report of a review at a risk-based depth deliverable, and states the depth and its reason', () => {
    const runDir = queueRun({ run: { purpose: 'review', readingDepth: 'risk-based' } });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({
      ok: true,
      purpose: 'review',
      deliverable: true,
      readingDepth: { depth: 'risk-based', reason: 'Out of time.' },
      coverage: { complete: false, groups: [{ id: 'G01', directory: 'scripts', disposition: 'confirmed' }] },
    });
    const markdown = readReport(runDir);
    expect(markdown).toContain('for a review, at a risk-based reading depth: Out of time.\n');
    expect(markdown).toContain('- **Reading depth**: risk-based: Out of time.');
    expect(markdown).toContain('| G01 | scripts | 1 | confirmed | Build scripts do not ship. |');
  });
});

// region | Helpers

/** Writes the limits into `added.json` and names the file in the run record, as `add` would. */
function writeLimits(runDir: string, limits: readonly RecordedLimit[]): void {
  writeFileSync(path.join(runDir, 'added.json'), JSON.stringify({ items: [], limits }));
  updateRunRecord(runDir, (record) => ({ ...record, additions: { output: 'added.json', rounds: [] } }));
}

/**
 * Copies the library's brief into a scratch directory with its default template, and with its lenses unless `lenses`
 * is false, removing the severity scale's definitions when `severityScale` is false. Returns the copy's path.
 */
function copyBrief(options: { lenses?: boolean; severityScale?: boolean }): string {
  const directory = makeScratchDir('security-brief-');
  const brief = readFileSync(BRIEF_FILE, 'utf8');
  const file = path.join(directory, 'brief.md');
  writeFileSync(file, options.severityScale === false ? brief.replace('## Severity scale', '## Scale') : brief);
  mkdirSync(path.join(directory, 'report-templates'));
  copyFileSync(resolveReportTemplate('default'), path.join(directory, 'report-templates', 'default.md'));
  if (options.lenses !== false) {
    mkdirSync(path.join(directory, 'lenses'));
    for (const lens of ['owasp-top-10.md', 'supplementary.md']) {
      copyFileSync(path.join(path.dirname(BRIEF_FILE), 'lenses', lens), path.join(directory, 'lenses', lens));
    }
  }
  return file;
}

// endregion | Helpers

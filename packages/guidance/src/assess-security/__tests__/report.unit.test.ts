import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import { LENS_REPORTS_DIR } from '../lens-reports.ts';
import { RECORDS_FILE } from '../records-file.ts';
import type { ReportNotes } from '../report-input-schemas.ts';
import { readRunRecord, updateRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { buildReviewedRun } from '../test-utils/build-reviewed-run.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';
import { readAllFiles } from '../test-utils/read-all-files.ts';

const CONTEXT = buildContext('/nowhere');

/** The brief before finding texts, under which a report shows the lens wording of each finding. */
const PRE_TEXT_BRIEF_VERSION = 23;

/** A template that places each block that shows a finding's text: the summary, and the condensed and full entries. */
const TEXT_TEMPLATE = [
  '---',
  'variant: default',
  '---',
  '',
  '# Findings',
  '',
  '<!-- report:header -->',
  '',
  '<!-- report:summary-of-findings -->',
  '',
  '<!-- report:detailed-findings condensed -->',
  '',
  '<!-- report:detailed-findings -->',
  '',
  '<!-- report:limitations -->',
].join('\n');

/** A disposition of every row of the rehearsal queue that `queueRun` builds. */
const DISPOSITIONS = [
  { row: 'M01', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
  { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
  {
    row: 'M03',
    disposition: 'changed',
    likelihood: 3,
    impact: 3,
    condition: null,
    reason: 'Any user.',
    reviewer: 'Bo',
  },
  { row: 'semgrep-01', disposition: 'confirmed', reason: 'A constant.' },
  { row: 'U01', disposition: 'confirmed', reason: 'The queue is out of scope.' },
  { row: 'G01', disposition: 'confirmed', reason: 'Build scripts do not ship.' },
];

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
  '## Scope and method',
  '## Assumptions, limitations, and open questions',
  '## Summary of findings',
  '## Detailed findings',
  '## Recommendations',
  '## Disclaimer',
  '## Appendices',
];

describe('report', () => {
  it('refuses while any row lacks a disposition, and writes nothing', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS.slice(0, 4));

    expect(report(runDir)).toMatchObject({ ok: false, error: 'undisposed-items', rows: ['U01', 'G01'] });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
    expect(readRunRecord(runDir).report).toBeUndefined();
  });

  it('refuses with missing-report-notes before the notes exist', () => {
    const runDir = queueRun({ notes: null });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'missing-report-notes' });
  });

  it.each([['--template'], ['--brief']])('requires %s', (flag) => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    const argv = ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE];
    argv.splice(argv.indexOf(flag), 2);

    expect(runCli(argv, CONTEXT)).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it('reports a sensitive file that no attestation names as unread, without refusing', () => {
    const runDir = queueRun({ sensitive: ['app'] });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: true });
    expect(readRunRecord(runDir).report?.attestations).toEqual([
      { row: 'C01', files: ['app/auth/session.ts'], filesRead: [], reviewer: 'Ada' },
      { row: 'C02', files: ['app/auth/session.ts', 'app/db.ts', 'app/server.ts'], filesRead: [], reviewer: 'Ada' },
    ]);
    expect(readReport(runDir)).toContain('| C01 | app/auth | — | app/auth/session.ts |');
  });

  it('attests every file of a row named by its ID, and a file named by its path in each row that covers it', () => {
    const runDir = queueRun({ sensitive: ['app'] });
    writeDispositions(runDir, DISPOSITIONS, ['C01', 'app/db.ts']);

    expect(report(runDir)).toMatchObject({ ok: true });
    const attestations = readRunRecord(runDir).report?.attestations ?? [];
    expect(attestations.map(({ row, filesRead }) => [row, filesRead])).toEqual([
      ['C01', ['app/auth/session.ts']],
      ['C02', ['app/auth/session.ts', 'app/db.ts']],
    ]);
    expect(readRunRecord(runDir).report?.dispositions.map(({ row }) => row)).not.toContain('C01');
    const markdown = readReport(runDir);
    expect(markdown).toContain('| C01 | app/auth | all files (1), by Ada | — |');
    expect(markdown).toContain('| C02 | app | app/auth/session.ts, app/db.ts, by Ada | app/server.ts |');
  });

  it.each([
    ['a directory', 'app/auth'],
    ['a file outside the sensitive code', 'scripts/build.ts'],
    ['an unknown row', 'C09'],
  ])('refuses an attestation that names %s', (_label, entry) => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS, [entry]);

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain(entry);
  });

  it.each([
    ['confirmed', ['app/auth/session.ts']],
    ['rejected', []],
  ])("reads an earlier helper's `%s` sensitive-code entry as an attestation", (disposition, filesRead) => {
    const runDir = queueRun();
    writeDispositions(runDir, [...DISPOSITIONS, { row: 'C01', disposition, reason: 'Read in full.', reviewer: 'Bo' }]);

    expect(report(runDir)).toMatchObject({ ok: true });
    const record = readRunRecord(runDir).report;
    expect(record?.attestations).toEqual([{ row: 'C01', files: ['app/auth/session.ts'], filesRead, reviewer: 'Bo' }]);
    expect(record?.dispositions.map(({ row }) => row)).not.toContain('C01');
  });

  it('records each disposition with its reviewer, resolved severity, and whether it followed the recommendation', () => {
    const runDir = queueRun({
      recommendations: [
        { row: 'M02', disposition: 'rejected', reason: 'Parameterized.' },
        { row: 'M03', disposition: 'changed', likelihood: 3, impact: 3, condition: null, reason: 'Any user.' },
        { row: 'U01', disposition: 'rejected', reason: 'Trace it.' },
      ],
    });
    writeDispositions(runDir, DISPOSITIONS);

    expect(report(runDir)).toMatchObject({ ok: true, output: 'report.md' });

    const dispositions = readRunRecord(runDir).report?.dispositions ?? [];
    expect(
      dispositions.map(({ row, reviewer, acceptedRecommendation }) => [row, reviewer, acceptedRecommendation]),
    ).toEqual([
      ['M01', 'Ada', null],
      ['M02', 'Ada', true],
      ['M03', 'Bo', true],
      ['semgrep-01', 'Ada', null],
      ['U01', 'Ada', false],
      ['G01', 'Ada', null],
    ]);
    expect(dispositions[0]?.severity).toEqual({ likelihood: 2, impact: 3, severity: 'high', condition: null });
    expect(dispositions[1]?.severity).toBeNull();
    expect(dispositions[2]?.severity).toEqual({ likelihood: 3, impact: 3, severity: 'critical', condition: null });
  });

  it.each([
    [
      'one finding',
      [{ row: 'M03', disposition: 'consolidated', into: ['M01'], reason: 'The same flaw as M01.' }],
      { M01: 'critical' },
    ],
    [
      'two findings',
      [
        { row: 'M02', disposition: 'confirmed', reason: 'The query is concatenated.' },
        { row: 'M03', disposition: 'consolidated', into: ['M01', 'M02'], reason: 'The same flaw as M01 and M02.' },
      ],
      { M01: 'critical', M02: 'critical' },
    ],
  ])('consolidates a finding into %s, which each take its higher headline severity', (_label, entries, expected) => {
    const runDir = queueRun();
    const rows = new Set(entries.map(({ row }) => row));
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => !rows.has(row)), ...entries]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const dispositions = readRunRecord(runDir).report?.dispositions ?? [];
    expect(dispositions.find(({ row }) => row === 'M03')).toMatchObject({
      disposition: 'consolidated',
      severity: null,
      into: entries.at(-1)?.into,
    });
    for (const [row, severity] of Object.entries(expected)) {
      expect(dispositions.find((disposition) => disposition.row === row)?.severity).toEqual({
        likelihood: 3,
        impact: 3,
        severity,
        condition: null,
      });
    }
  });

  it('keeps the severity of an absorber at the same or a higher level than the consolidated finding', () => {
    const runDir = queueRun();
    const entries = [
      { row: 'M01', disposition: 'consolidated', into: ['M03'], reason: 'The same flaw as M03.' },
      { row: 'M02', disposition: 'consolidated', into: ['M03'], reason: 'The same flaw as M03.' },
      { row: 'M03', disposition: 'changed', likelihood: 3, impact: 2, condition: null, reason: 'Any user.' },
    ];
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => !row.startsWith('M')), ...entries]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const m03 = readRunRecord(runDir).report?.dispositions.find(({ row }) => row === 'M03');
    expect(m03?.severity).toEqual({ likelihood: 3, impact: 2, severity: 'high', condition: null });
  });

  it("lists a consolidated finding's locations under its absorber, and neither as a finding nor as rejected", () => {
    const runDir = queueRun();
    const consolidated = { row: 'M03', disposition: 'consolidated', into: ['M01'], reason: 'The same flaw as M01.' };
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== 'M03'), consolidated]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const markdown = readReport(runDir);
    const m01 = markdown.slice(
      markdown.indexOf('### M01'),
      markdown.indexOf('\n### ', markdown.indexOf('### M01') + 1),
    );
    expect(m01).toContain('- **Severity**: critical, likelihood 3 × impact 3');
    expect(m01).toMatch(/- \*\*Locations\*\*: .*app\/auth\/session\.ts.*app\/server\.ts/);
    expect(markdown).not.toContain('### M03');
    expect(markdown).not.toMatch(/\| M03 \|/);
    expect(markdown).toContain('| U01 | app/queue.ts:8: The job leaves the process. | M01 |');
  });

  it('refuses a disposition that consolidates a finding into a rejected one', () => {
    const runDir = queueRun();
    const consolidated = { row: 'M03', disposition: 'consolidated', into: ['M02'], reason: 'The same flaw as M02.' };
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== 'M03'), consolidated]);

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
    expect(result.ok ? '' : result.message).toContain('M03 is consolidated into M02, which is itself rejected');
  });

  it("renders the default template's nine sections in order, and records the template and the notes", () => {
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
    ['a lens file that is missing beside the brief', { lenses: false }, 'lenses/'],
    ['a brief without a severity scale', { severityScale: false }, 'Severity scale'],
  ])('refuses %s, naming it', (_label, copy, named) => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);

    const result = report(runDir, { brief: copyBrief(copy) });

    expect(result).toMatchObject({ ok: false, error: 'invalid-input' });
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

  it('writes the report to --out, and replaces it on a second run', () => {
    const runDir = queueRun();
    writeDispositions(runDir, DISPOSITIONS);
    const out = path.join(makeScratchDir('security-report-'), 'deliverable.md');
    report(runDir);

    expect(report(runDir, { extra: ['--out', out] })).toMatchObject({ ok: true, output: out });
    expect(readFileSync(out, 'utf8')).toContain('# Security review report');
    expect(readRunRecord(runDir).report?.output).toBe(out);
    expect(runCli(['queue', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: false, error: 'invalid-args' });
  });

  it.each([
    ['an unknown row', { row: 'M09', disposition: 'confirmed', reason: 'x' }],
    [
      '`changed` on a row that is not a finding',
      { row: 'C01', disposition: 'changed', likelihood: 1, impact: 1, reason: 'x' },
    ],
  ])('refuses a disposition for %s', (_label, entry) => {
    const runDir = queueRun();
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== entry.row && row !== 'M03'), entry]);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'invalid-input' });
  });

  it("gives `confirmed` on an item with two severities the item's headline severity", () => {
    const runDir = queueRun();
    const confirmed = { row: 'M03', disposition: 'confirmed', reason: 'Both lenses hold.' };
    writeDispositions(runDir, [...DISPOSITIONS.filter(({ row }) => row !== 'M03'), confirmed]);

    expect(report(runDir)).toMatchObject({ ok: true });

    const m03 = readRunRecord(runDir).report?.dispositions.find(({ row }) => row === 'M03');
    expect(m03?.severity).toEqual({ likelihood: 3, impact: 3, severity: 'critical', condition: null });
  });

  it('lists the traces that a closing read closed beside the findings that depended on them', () => {
    const runDir = queueRun({ run: { closeFlow: true } });
    writeDispositions(
      runDir,
      DISPOSITIONS.filter(({ row }) => row !== 'U01'),
    );

    expect(report(runDir)).toMatchObject({ ok: true });

    expect(readReport(runDir)).toContain('**Traces closed in review**:\n\n- The worker checks the owner.');
  });

  it('reports missing-queue before a queue', () => {
    expect(report(buildReviewedRun())).toMatchObject({ ok: false, error: 'missing-queue' });
  });
});

describe('report with finding texts', () => {
  it('shows the approved wording in place of the lens wording, and leaves the evidence as it was', () => {
    const runDir = queueRun({ briefVersion: 24 });
    writeDispositions(runDir, DISPOSITIONS);
    writeFindingTexts(runDir, ['M01', 'M03']);
    expect(runCli(['rule', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true });
    const evidence = [path.join(runDir, 'merged.json'), path.join(runDir, RECORDS_FILE)].map((file) =>
      readFileSync(file, 'utf8'),
    );
    const lensReports = readAllFiles(path.join(runDir, LENS_REPORTS_DIR));

    expect(report(runDir, { template: writeTemplate(TEXT_TEMPLATE) })).toMatchObject({
      ok: true,
      findings: [{ id: 'M03', text: { title: 'M03 for the client' } }, { id: 'M01' }],
    });
    const markdown = readReport(runDir);
    expect(markdown).toContain('| M03: M03 for the client | OWASP Top 10:2025 A01: Broken Access Control |');
    expect(markdown).toContain(
      '- **M03** M03 for the client, critical (L3×I3), `app/server.ts:10-12 (+1)`: M03: any user can read another user\'s account. **Fix**: M03: check the owner of the account. The attack path, the references, and the open questions are under "M03: M03 for the client".',
    );
    const m03 = markdown.slice(markdown.indexOf('### M03'), markdown.indexOf('### M01'));
    expect(m03).toContain('- **Category**: OWASP Top 10:2025 A01: Broken Access Control');
    expect(m03).toContain("**Description**: M03: any user can read another user's account.");
    expect(m03).toContain('**Attack path**:\n\nM03: request the account by its ID.');
    expect(m03).toContain('**Fix**:\n\nM03: check the owner of the account.');
    for (const lensWording of [
      'The handler returns any account without checking its owner.',
      'An authenticated user requests another account by ID.',
      'Check that the account belongs to the session user.',
    ]) {
      expect(markdown).not.toContain(lensWording);
    }
    expect(
      [path.join(runDir, 'merged.json'), path.join(runDir, RECORDS_FILE)].map((file) => readFileSync(file, 'utf8')),
    ).toEqual(evidence);
    expect(readAllFiles(path.join(runDir, LENS_REPORTS_DIR))).toEqual(lensReports);
  });

  it("gives a finding the locations and the weakness that its text states, in place of the lenses'", () => {
    const runDir = queueRun({ briefVersion: 24 });
    writeDispositions(runDir, DISPOSITIONS);
    const locations = [
      { file: 'app/accounts.ts', startLine: 7, endLine: 9 },
      { file: 'app/server.ts', startLine: 30, endLine: null },
    ];
    const weakness = { cwe: 'CWE-639', name: 'Authorization Bypass Through User-Controlled Key' };
    writeFindingTexts(runDir, ['M01', 'M03'], { M03: { locations, weakness } });
    expect(runCli(['rule', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true });

    expect(report(runDir)).toMatchObject({
      ok: true,
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M03',
          file: 'app/accounts.ts',
          startLine: 7,
          endLine: 9,
          locations: locations.map((position) => ({ ...position, sources: [] })),
          references: expect.arrayContaining(['CWE-639: Authorization Bypass Through User-Controlled Key']),
        }),
      ]),
    });
  });

  it('refuses a final finding without an approved text in a run begun under brief 24', () => {
    const runDir = queueRun({ briefVersion: 24 });
    writeDispositions(runDir, DISPOSITIONS);
    writeFindingTexts(runDir, ['M01']);
    runCli(['rule', '--run-dir', runDir], CONTEXT);

    expect(report(runDir)).toMatchObject({ ok: false, error: 'missing-finding-texts', findings: ['M03'] });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });
});

// region | Helpers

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

/**
 * Builds a run, a rehearsal begun under brief 23 unless the options say otherwise, and its queue, with any
 * recommendations and reading notes given, with `app/auth` and any further sensitive paths given as its sensitive code,
 * and with report notes unless `notes` is null.
 */
function queueRun(
  options: {
    briefVersion?: 10 | 23 | 24;
    notes?: ReportNotes | null;
    recommendations?: ReadonlyArray<Record<string, unknown>>;
    reading?: ReadonlyArray<Record<string, unknown>>;
    run?: Parameters<typeof buildReviewedRun>[0];
    sensitive?: readonly string[];
  } = {},
): string {
  const {
    briefVersion = PRE_TEXT_BRIEF_VERSION,
    notes = buildReportNotes(),
    recommendations = [],
    reading,
    run = {},
    sensitive = [],
  } = options;
  const runDir = buildReviewedRun(run);
  updateRunRecord(runDir, (record) => ({ ...record, briefVersion }));
  if (recommendations.length > 0 || reading !== undefined) {
    writeFileSync(path.join(runDir, 'recommendations.json'), JSON.stringify({ items: recommendations, reading }));
  }
  if (notes !== null) writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(notes));
  const flags = [
    ...['app/auth', ...sensitive].flatMap((sensitivePath) => ['--sensitive', sensitivePath]),
    '--unread-reason',
    'scripts=Out of time.',
  ];
  const result = runCli(['queue', '--run-dir', runDir, ...flags], CONTEXT);
  if (!result.ok) throw new Error(`queue failed: ${result.message}`);
  return runDir;
}

/** Reads the rendered report from the run directory. */
function readReport(runDir: string): string {
  return readFileSync(path.join(runDir, 'report.md'), 'utf8');
}

/** Runs `report` with the default template and the library's brief unless the options name others. */
function report(
  runDir: string,
  options: { template?: string; brief?: string; extra?: readonly string[] } = {},
): ReturnType<typeof runCli> {
  const { template = resolveReportTemplate('default'), brief = BRIEF_FILE, extra = [] } = options;
  return runCli(['report', '--run-dir', runDir, '--template', template, '--brief', brief, ...extra], CONTEXT);
}

/** Writes `dispositions.json` with the entries and attestations, by the reviewer Ada unless an entry names another. */
function writeDispositions(
  runDir: string,
  items: ReadonlyArray<Record<string, unknown>>,
  read?: readonly string[],
): void {
  writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items, read }));
}

/** Writes `finding-texts.json` with a text for each row, by the reviewer Ada, adding each row's `approved` fields. */
function writeFindingTexts(
  runDir: string,
  rows: readonly string[],
  approved: Partial<Record<string, Record<string, unknown>>> = {},
): void {
  const texts = rows.map((row) => ({
    row,
    title: `${row} for the client`,
    description: `${row}: any user can read another user's account.`,
    attackPath: `${row}: request the account by its ID.`,
    fix: `${row}: check the owner of the account.`,
    ...approved[row],
  }));
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
}

/** Writes a template into a scratch directory and returns its path. */
function writeTemplate(content: string): string {
  const file = path.join(makeScratchDir('security-template-'), 'report-template.md');
  writeFileSync(file, content);
  return file;
}

// endregion | Helpers

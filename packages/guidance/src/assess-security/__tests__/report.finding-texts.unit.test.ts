import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { LENS_REPORTS_DIR } from '../lens-reports.ts';
import { RECORDS_FILE } from '../records-file.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { readAllFiles } from '../test-utils/read-all-files.ts';
import { readReport } from '../test-utils/read-run-file.ts';
import { DISPOSITIONS, queueRun, report, writeDispositions, writeTemplate } from '../test-utils/report-fixtures.ts';

const CONTEXT = buildContext('/nowhere');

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

  it('refuses a final finding whose text lacks a weakness in a run begun under brief 27', () => {
    const runDir = queueRun({ briefVersion: 27 });
    writeDispositions(runDir, DISPOSITIONS);
    const weakness = { cwe: 'CWE-639', name: 'Authorization Bypass Through User-Controlled Key' };
    writeFindingTexts(runDir, ['M01'], { M01: { weakness } });
    expect(runCli(['rule', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true });
    // `rule` refuses a text without a weakness, so `record` appends M03's.
    const text = { type: 'finding-text', by: { kind: 'person', name: 'Ada' }, observation: 'O03', supersedes: null };
    const file = path.join(runDir, 'text-record.json');
    writeFileSync(file, JSON.stringify({ ...text, title: 'M03', description: 'D.', attackPath: 'A.', fix: 'F.' }));
    expect(runCli(['record', '--run-dir', runDir, '--file', file], CONTEXT)).toMatchObject({ ok: true });

    expect(report(runDir)).toMatchObject({
      ok: false,
      error: 'invalid-input',
      message: 'finding texts without a weakness: M03',
    });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });

  it('renders texts without a weakness in a run begun under brief 26', () => {
    const runDir = queueRun({ briefVersion: 26 });
    writeDispositions(runDir, DISPOSITIONS);
    writeFindingTexts(runDir, ['M01', 'M03']);
    expect(runCli(['rule', '--run-dir', runDir], CONTEXT)).toMatchObject({ ok: true });

    expect(report(runDir)).toMatchObject({ ok: true });
  });
});

// region | Helpers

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

// endregion | Helpers

import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import type { ReportNotes } from '../report-input-schemas.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { readReport } from '../test-utils/read-run-file.ts';
import { DISPOSITIONS, queueRun, report, writeDispositions } from '../test-utils/report-fixtures.ts';

const CONTEXT = buildContext('/nowhere');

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

// region | Helpers

/** Returns the text of a report's section under the heading, up to the next heading of its level. */
function readSection(markdown: string, heading: string): string {
  const start = markdown.indexOf(`${heading}\n`);
  const rest = markdown.slice(start + heading.length + 1);
  const end = rest.search(/^## /m);
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

/**
 * Queues a run begun under the brief version, disposes of it with `DISPOSITIONS`, rules on a text with a weakness for
 * each final finding, and writes report notes with the fields given.
 */
function ruleRun(briefVersion: 26 | 27, notes: Partial<ReportNotes>): string {
  const runDir = queueRun({ briefVersion, notes: buildReportNotes(notes) });
  writeDispositions(runDir, DISPOSITIONS);
  const texts = ['M01', 'M03'].map((row) => ({
    row,
    title: `${row} for the client`,
    description: `${row}: any user can read another user's account.`,
    attackPath: `${row}: request the account by its ID.`,
    fix: `${row}: check the owner of the account.`,
    weakness: { cwe: 'CWE-639', name: 'Authorization Bypass Through User-Controlled Key' },
  }));
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
  const ruled = runCli(['rule', '--run-dir', runDir], CONTEXT);
  if (!ruled.ok) throw new Error(`rule failed: ${ruled.message}`);
  return runDir;
}

// endregion | Helpers

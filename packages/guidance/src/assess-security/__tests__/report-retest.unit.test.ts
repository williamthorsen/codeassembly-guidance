import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { buildContext } from '../test-utils/build-context.ts';
import {
  buildQueuedRetest,
  buildSealedRetest,
  CARRIED_M02,
  FIXED_RULINGS,
  OPEN_RULINGS,
} from '../test-utils/build-match-retest.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';

/** Matches a severity that an earlier run rated high. */
const high: unknown = expect.objectContaining({ severity: 'high' });

describe('report in a retest', () => {
  it('names each finding by its ID in the chain, with its status, earlier severity, and regression', () => {
    const result = report(buildSealedRetest());

    expect(result).toMatchObject({
      ok: true,
      findings: [
        { id: 'M02', followUp: { status: 'open', regressed: false, earlierSeverity: high } },
        {
          id: 'M01',
          followUp: {
            status: 'open',
            regressed: true,
            earlierSeverity: high,
            reason: 'The owner check is missing again.',
            observedByLens: true,
          },
        },
        { id: 'M03', followUp: { status: 'not-retested', regressed: false, earlierSeverity: high } },
        {
          id: 'M06',
          followUp: { status: 'open', regressed: false, earlierSeverity: null, reason: null, observedByLens: true },
        },
      ],
      resolved: [{ id: 'M04', status: 'duplicate-of' }],
    });
  });

  it('gives a carried finding its carried attack path and fix, and its location at its origin commit', () => {
    const runDir = buildSealedRetest();

    const result = report(runDir);

    expect(result).toMatchObject({
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M02',
          label: 'OWASP Top 10:2025',
          entry: 'A05',
          severity: 'critical',
          sources: [{ reference: 'M02', attackPath: CARRIED_M02.attackPath, fix: CARRIED_M02.fix }],
          followUp: expect.objectContaining({
            observedByLens: false,
            origin: { commit: 'a'.repeat(40), file: 'app/db.ts', startLine: 3, endLine: null },
          }),
        }),
      ]),
    });
    const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    expect(rendered).toContain(CARRIED_M02.attackPath);
    expect(rendered).toContain(CARRIED_M02.fix);
  });

  it('builds a finding that was not retested from its origin evidence, at its last known severity', () => {
    const result = report(buildSealedRetest());

    expect(result).toMatchObject({
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M03',
          severity: 'high',
          likelihood: 2,
          impact: 3,
          file: 'app/gone.ts',
          sources: [expect.objectContaining({ reference: 'M03' })],
          followUp: expect.objectContaining({ reason: 'app/gone.ts was deleted.', observedByLens: false }),
        }),
      ]),
    });
  });

  it('lists the fixed and duplicate findings apart, outside the risk matrix', () => {
    const result = report(buildSealedRetest(FIXED_RULINGS));

    expect(result).toMatchObject({
      findings: [{ id: 'M03' }, { id: 'M06' }],
      resolved: [
        { id: 'M01', status: 'fixed', earlierSeverity: high, setByThisRun: true },
        {
          id: 'M02',
          status: 'fixed',
          earlierSeverity: expect.objectContaining({ severity: 'high' }),
          reviewer: 'Ada',
          setByThisRun: true,
        },
        { id: 'M04', status: 'duplicate-of', duplicateOf: 'M02', earlierSeverity: high, setByThisRun: false },
      ],
    });
    const matrix = JSON.stringify(result.ok ? result['matrix'] : null);
    expect(matrix).toContain('M03');
    expect(matrix).toContain('M06');
    expect(matrix).not.toMatch(/M0[1247]/);
  });

  it('leaves a rejected row that a follow-up cites out of the rows rejected in review', () => {
    const result = report(buildSealedRetest(FIXED_RULINGS));

    expect(result).toMatchObject({ ok: true });
    expect(JSON.stringify(result.ok ? result['others'] : null)).not.toMatch(/M0[78]/);
  });

  it('takes the open questions by finding ID', () => {
    const question = { id: 'Q01', question: 'Is the route public?', effect: 'Lower when it is not.' };

    const byRow = report(buildSealedRetest(), {
      questions: [{ ...question, findings: ['M08'] }],
      ratingRule: 'Rated as public.',
    });
    const byFinding = report(buildSealedRetest(), {
      questions: [{ ...question, findings: ['M02'] }],
      ratingRule: 'Rated as public.',
    });

    expect(byRow).toMatchObject({ ok: false, error: 'invalid-input', message: expect.stringContaining('M08') });
    expect(byFinding).toMatchObject({
      findings: expect.arrayContaining([expect.objectContaining({ id: 'M02', questions: ['Q01'] })]),
    });
  });

  it('states each status and severity pair in the summary, the resolved findings after those that count', () => {
    const runDir = buildSealedRetest();

    report(runDir);

    expect(readSummaryRows(runDir)).toEqual([
      '| M02 | OWASP Top 10:2025 A05: Injection | open | high (L2×I3) → critical (L3×I3) | app/db.ts:3 |',
      '| M01 | OWASP Top 10:2025 A01: Broken Access Control | open (regression) | high (L2×I3) → high (L2×I3) | app/server.ts:10-12 |',
      '| M03 | SQL injection in the search query A03 | not retested | high (L2×I3) → high (L2×I3) | `app/gone.ts:1` at `aaaaaaaaaaaa` |',
      '| M06 | OWASP Top 10:2025 A05: Injection | open | — → medium (L2×I2) | app/db.ts:3 |',
      '| M04 | SQL injection in the search query A03 | duplicate of M02 | high (L2×I3) → — | `app/db.ts:3` at `aaaaaaaaaaaa` |',
    ]);
  });

  it('says that no lens observed a carried finding again, and gives its location at its origin commit', () => {
    const runDir = buildSealedRetest();

    report(runDir);

    const entry = readEntry(runDir, 'M02');
    expect(entry).toContain('- **Status**: open\n- **Severity**: high (L2×I3) → critical (L3×I3)');
    expect(entry).toContain('- **Location**: `app/db.ts:3`');
    expect(entry).toContain('- **Location at its origin commit**: `app/db.ts:3` at `aaaaaaaaaaaa`');
    expect(entry).toContain('**Not observed again**: No lens reported this flaw in this retest.');
    expect(readEntry(runDir, 'M01')).toContain('- **Status**: open (regression)\n- **Severity**: high (L2×I3) → high');
    expect(readEntry(runDir, 'M06')).not.toContain('origin commit');
  });

  it("gives a finding that was not retested the reason and its origin commit's location, attack path, and fix", () => {
    const runDir = buildSealedRetest();

    report(runDir);

    const entry = readEntry(runDir, 'M03');
    expect(entry).toContain('- **Status**: not retested');
    expect(entry).toContain('- **Location at its origin commit**: `app/gone.ts:1` at `aaaaaaaaaaaa`');
    expect(entry).not.toContain('- **Location**:');
    expect(entry).toContain('**Not retested**: app/gone.ts was deleted.');
    expect(entry).toContain('A user submits a crafted search term.');
    expect(entry).toContain('Pass the term as a bound parameter.');
  });

  it("gives each finding that the run resolved a short entry with the reviewer's reason, and no other one", () => {
    const runDir = buildSealedRetest(FIXED_RULINGS);

    report(runDir);

    const entry = readEntry(runDir, 'M02');
    expect(entry).toContain('- **Status**: fixed\n- **Severity**: high (L2×I3) → —');
    expect(entry).toContain("**Reviewer's reason**: The query binds its parameter.");
    expect(entry).not.toContain('**Attack path**');
    expect(readFileSync(path.join(runDir, 'report.md'), 'utf8')).not.toContain('### M04');
    expect(readSummaryRows(runDir).slice(-3)).toEqual([
      '| M01 | SQL injection in the search query A03 | fixed | high (L2×I3) → — | `app/server.ts:10-12` at `aaaaaaaaaaaa` |',
      '| M02 | SQL injection in the search query A03 | fixed | high (L2×I3) → — | `app/db.ts:3` at `aaaaaaaaaaaa` |',
      '| M04 | SQL injection in the search query A03 | duplicate of M02 | high (L2×I3) → — | `app/db.ts:3` at `aaaaaaaaaaaa` |',
    ]);
  });

  it('states the status and the severity pair in the condensed findings', () => {
    const runDir = buildSealedRetest(FIXED_RULINGS);
    const template = path.join(runDir, 'report-template.md');
    writeFileSync(
      template,
      [
        '---',
        'variant: default',
        '---',
        '',
        '# Findings',
        '',
        '<!-- report:detailed-findings condensed -->',
        '',
        '## Full findings',
        '',
        '<!-- report:detailed-findings -->',
      ].join('\n'),
    );

    expect(report(runDir, {}, template)).toMatchObject({ ok: true });

    const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    expect(rendered).toContain(
      '- **M03** A03, not retested, high (L2×I3) → high (L2×I3), `app/gone.ts:1` at `aaaaaaaaaaaa`:',
    );
    expect(rendered).toContain('- **M06** A05 Injection, open, — → medium (L2×I2), `app/db.ts:3`:');
    expect(rendered).toContain('- **M02** A03, fixed, high (L2×I3) → —: The query binds its parameter.');
  });

  it('refuses an unsealed retest, and writes nothing', () => {
    const runDir = buildQueuedRetest();
    writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', ...OPEN_RULINGS }));

    const result = report(runDir);

    expect(result).toMatchObject({ ok: false, error: 'unsealed-run' });
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });
});

// region | Helpers

type CliResult = ReturnType<typeof runCli>;

/** Returns the rendered report's full entry of a finding: the text from its heading to the next heading. */
function readEntry(runDir: string, id: string): string {
  const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const [, rest = ''] = rendered.split(`\n### ${id}: `);
  return rest.split(/\n##+ /, 1)[0] ?? '';
}

/** Returns the rows of the rendered report's summary of findings, without the table's header. */
function readSummaryRows(runDir: string): string[] {
  const rendered = readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const [, rest = ''] = rendered.split('\n## Summary of findings\n', 2);
  return (rest.split('\n## ', 1)[0] ?? '').split('\n').filter((line) => /^\| M\d/.test(line));
}

/** Writes the report notes, with any field replaced, and runs `report` through a template, by default the default. */
function report(
  runDir: string,
  notes: Parameters<typeof buildReportNotes>[0] = {},
  template = resolveReportTemplate('default'),
): CliResult {
  writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(buildReportNotes(notes)));
  return runCli(
    ['report', '--run-dir', runDir, '--template', template, '--brief', BRIEF_FILE],
    buildContext('/nowhere'),
  );
}

// endregion | Helpers

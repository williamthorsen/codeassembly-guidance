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

describe('report in a retest', () => {
  it('names each finding by its ID in the chain, with its status, earlier severity, and regression', () => {
    const result = report(buildSealedRetest());

    const high = expect.objectContaining({ severity: 'high' });
    expect(result).toMatchObject({
      ok: true,
      findings: [
        { id: 'M02', followUp: { status: 'open', regressed: false, earlierSeverity: high } },
        {
          id: 'M01',
          followUp: {
            status: 'open',
            regressed: true,
            earlierSeverity: null,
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
        { id: 'M01', status: 'fixed', reason: 'The owner check is still in place.', setByThisRun: true },
        {
          id: 'M02',
          status: 'fixed',
          earlierSeverity: expect.objectContaining({ severity: 'high' }),
          reviewer: 'Ada',
          setByThisRun: true,
        },
        { id: 'M04', status: 'duplicate-of', duplicateOf: 'M02', earlierSeverity: null, setByThisRun: false },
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

/** Writes the report notes, with any field replaced, and runs `report` through the default template. */
function report(runDir: string, notes: Parameters<typeof buildReportNotes>[0] = {}): CliResult {
  writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(buildReportNotes(notes)));
  return runCli(
    ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE],
    buildContext('/nowhere'),
  );
}

// endregion | Helpers

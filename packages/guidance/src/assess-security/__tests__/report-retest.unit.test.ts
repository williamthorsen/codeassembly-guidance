import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildQueuedRetest, CARRIED_M02 } from '../test-utils/build-match-retest.ts';
import { buildReportNotes } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';

describe('report in a retest', () => {
  it("renders a carried finding with its lens entry, attack path, and fix from the item's carried evidence", () => {
    const runDir = buildQueuedRetest();
    const items = ['M06', 'M07', 'M08'].map((row) => ({ row, disposition: 'confirmed', reason: 'It holds.' }));
    writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items }));
    writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(buildReportNotes()));

    const result = runCli(
      ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE],
      buildContext('/nowhere'),
    );

    expect(result).toMatchObject({ ok: true });
    expect(result).toMatchObject({
      findings: expect.arrayContaining([
        expect.objectContaining({
          id: 'M08',
          label: 'OWASP Top 10:2025',
          entry: 'A05',
          severity: 'critical',
          sources: [{ reference: 'M02', attackPath: CARRIED_M02.attackPath, fix: CARRIED_M02.fix }],
        }),
      ]),
    });
    const report = readFileSync(path.join(runDir, 'report.md'), 'utf8');
    expect(report).toContain(CARRIED_M02.attackPath);
    expect(report).toContain(CARRIED_M02.fix);
  });
});

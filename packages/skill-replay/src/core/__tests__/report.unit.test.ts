import { describe, expect, it } from 'vitest';

import { parseReport, renderReportText, type Report, ReportError, scrubPaths, serializeReport } from '../report.ts';

/** A report with one passing and one failing scenario. */
const SAMPLE_REPORT: Report = {
  schemaVersion: 1,
  set: 'create-ticket',
  adapter: 'claude-code',
  harnessVersion: '2.1.352',
  ref: 'main',
  sha: '8dfbb59f0000000000000000000000000000000',
  models: ['claude-sonnet-5-5'],
  costUsd: 3.5,
  startedAt: '2026-12-19T05:00:00Z',
  scenarios: [
    { name: 'plain-github', trials: 3, passed: 3, failures: [] },
    {
      name: 'labels',
      trials: 3,
      passed: 2,
      failures: [
        {
          trial: 2,
          dir: 'trials/labels/2',
          endReason: 'completed',
          turns: 14,
          failedChecks: [
            { check: 'gh issue create with --label bug is called', evidence: '0 satisfying of 1 gh calls' },
          ],
        },
      ],
    },
  ],
};

describe(renderReportText, () => {
  it('names each scenario rate and each failing check with its evidence', () => {
    expect(renderReportText(SAMPLE_REPORT)).toBe(
      [
        'create-ticket/plain-github: 3/3 passed',
        'create-ticket/labels: 2/3 passed',
        '  trial 2 (trials/labels/2): ended with completed after 14 turns',
        '    ✗ gh issue create with --label bug is called: 0 satisfying of 1 gh calls',
        'create-ticket at main (8dfbb59f) on claude-code: claude-sonnet-5-5, $3.50',
        '',
      ].join('\n'),
    );
  });
});

describe(serializeReport, () => {
  it('round-trips through parseReport', () => {
    expect(parseReport(serializeReport(SAMPLE_REPORT), 'report.json')).toEqual(SAMPLE_REPORT);
  });
});

describe(parseReport, () => {
  it('names the source and the field of an invalid report', () => {
    const invalid = JSON.stringify({
      ...SAMPLE_REPORT,
      scenarios: [{ name: 'x', trials: 0, passed: 0, failures: [] }],
    });

    expect(() => parseReport(invalid, 'old.json')).toThrow(ReportError);
    expect(() => parseReport(invalid, 'old.json')).toThrow(/old\.json: scenarios\.0\.trials/u);
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseReport('{', 'old.json')).toThrow('old.json: not JSON');
  });
});

describe(scrubPaths, () => {
  it('replaces each root with its label, the longest root first', () => {
    const text =
      'gh issue create --body-file /tmp/run/work/tmp/body.md in /tmp/run/work/home/ai-artifacts by /Users/dev';

    const scrubbed = scrubPaths(text, [
      ['/tmp/run/work', '{work}'],
      ['/tmp/run/work/home', '~'],
      ['/Users/dev', '{home}'],
    ]);

    expect(scrubbed).toBe('gh issue create --body-file {work}/tmp/body.md in ~/ai-artifacts by {home}');
  });
});

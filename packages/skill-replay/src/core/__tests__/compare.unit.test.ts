import { describe, expect, it } from 'vitest';

import { compareReports, ComparisonRefused, renderComparisonText } from '../compare.ts';
import type { Report } from '../report.ts';

const BEFORE: Report = {
  schemaVersion: 1,
  set: 'create-ticket',
  adapter: 'claude-code',
  ref: 'main',
  sha: 'a'.repeat(40),
  models: ['claude-sonnet-5-5'],
  startedAt: '2026-12-19T05:00:00Z',
  scenarios: [
    { name: 'plain-github', trials: 3, passed: 3, failures: [] },
    { name: 'labels', trials: 3, passed: 2, failures: [] },
    { name: 'umbrella', trials: 3, passed: 3, failures: [] },
  ],
};

const AFTER: Report = {
  ...BEFORE,
  ref: '455',
  sha: 'b'.repeat(40),
  scenarios: [
    { name: 'plain-github', trials: 3, passed: 2, failures: [] },
    { name: 'labels', trials: 3, passed: 3, failures: [] },
    { name: 'jira-subtask', trials: 3, passed: 3, failures: [] },
  ],
};

describe(compareReports, () => {
  it('reports a fall, an added scenario, and a removed scenario', () => {
    const comparison = compareReports(BEFORE, AFTER, { force: false });

    expect(comparison).toEqual({
      falls: [{ name: 'plain-github', before: { passed: 3, trials: 3 }, after: { passed: 2, trials: 3 } }],
      added: ['jira-subtask'],
      removed: ['umbrella'],
      modelMismatch: undefined,
    });
    expect(renderComparisonText(comparison, BEFORE, AFTER)).toBe(
      [
        'create-ticket/plain-github: fell from 3/3 to 2/3',
        'create-ticket/jira-subtask: only in 455',
        'create-ticket/umbrella: only in main',
        'create-ticket: 1 scenario fell from main to 455',
        '',
      ].join('\n'),
    );
  });

  it('reports no fall when a report is compared with itself', () => {
    const comparison = compareReports(BEFORE, BEFORE, { force: false });

    expect(comparison.falls).toEqual([]);
    expect(renderComparisonText(comparison, BEFORE, BEFORE)).toBe(
      'create-ticket: no scenario fell from main to main\n',
    );
  });

  it('refuses reports whose models differ unless forced', () => {
    const other = { ...AFTER, models: ['claude-opus-5-5'] };

    expect(() => compareReports(BEFORE, other, { force: false })).toThrow(ComparisonRefused);
    expect(compareReports(BEFORE, other, { force: true }).modelMismatch).toEqual({
      before: ['claude-sonnet-5-5'],
      after: ['claude-opus-5-5'],
    });
  });

  it('refuses reports of different sets', () => {
    expect(() => compareReports(BEFORE, { ...AFTER, set: 'create-pr' }, { force: true })).toThrow(
      /different scenario sets/u,
    );
  });
});

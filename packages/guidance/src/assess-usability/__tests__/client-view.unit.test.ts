import { describe, expect, it } from 'vitest';

import { clientViewOf } from '../client-view.ts';
import { viewAt } from '../model.ts';
import type { Report } from '../schema.ts';
import { buildReport } from '../test-utils/build-report.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  'commit',
  'disposition',
  'evidence',
  'evidenceRoot',
  'files',
  'ideas',
  'lenses',
  'pullRequest',
  'records',
  'repository',
  'sources',
  'ticket',
]);

describe(clientViewOf, () => {
  it('does not contain any key that the client view omits', () => {
    const client = clientViewOf(viewAt(readFixtureReport(), 'developed'));

    expect(collectKeys(client).filter((key) => FORBIDDEN_KEYS.has(key))).toEqual([]);
  });

  it('does not contain any source id, evidence path, ticket, pull request, or file path of the report', () => {
    const report = readFixtureReport();
    const serialized = JSON.stringify(clientViewOf(viewAt(report, 'developed')));

    expect(internalValuesOf(report).filter((value) => serialized.includes(value))).toEqual([]);
  });

  describe('at the developed stage', () => {
    const client = clientViewOf(viewAt(readFixtureReport(), 'developed'));

    it('counts the findings, the addressed findings, and the changes by status', () => {
      expect(client.counts).toEqual({
        findings: 19,
        byEffect: { blocks: 2, slows: 5, confuses: 9, polish: 3 },
        addressed: 19,
        changes: 8,
        changesByStatus: { open: 0, planned: 1, prototyped: 3, fixed: 3, deferred: 1, declined: 0 },
      });
    });

    it('numbers the changes in the order of the file', () => {
      expect(client.changes.map((change) => `${change.number}:${change.id}`)).toEqual([
        '1:G1',
        '2:G2',
        '3:G3',
        '4:G4',
        '5:G5',
        '6:G6',
        '7:G7',
        '8:G8',
      ]);
    });

    it('takes the latest solution and the latest demo of each change', () => {
      const report = readFixtureReport();
      const latestText = report.records.findLast((record) => record.type === 'solution' && record.subject === 'G1');
      const change = client.changes.find((entry) => entry.id === 'G1');

      expect(change?.solution).toBe(latestText?.type === 'solution' ? latestText.text : undefined);
      expect(change?.demo).toBe('G1');
      expect(client.changes.find((entry) => entry.id === 'G8')).toMatchObject({ solution: null, demo: null });
    });

    it('names the change that addresses each finding, in rank order', () => {
      expect(client.findings.slice(0, 2).map((finding) => [finding.id, finding.change])).toEqual([
        ['F01', 'G1'],
        ['F02', 'G3'],
      ]);
    });

    it('keeps the client text', () => {
      expect(client.summary).toMatch(/^The queue page/);
      expect(client.scope?.split('\n\n')).toHaveLength(2);
      expect(client.limits).toHaveLength(2);
    });
  });

  describe('at the assessed stage', () => {
    const client = clientViewOf(viewAt(readFixtureReport(), 'assessed'));

    it('counts every change as open, without a solution or a demo', () => {
      expect(client.counts.changesByStatus).toEqual({
        open: 8,
        planned: 0,
        prototyped: 0,
        fixed: 0,
        deferred: 0,
        declined: 0,
      });
      expect(client.changes.every((change) => change.solution === null && change.demo === null)).toBe(true);
    });
  });

  it('takes a demo from an earlier solution when the latest has none, and reads only the records of the stage', () => {
    const records: Report['records'] = [
      { stage: 'triaged', type: 'solution', subject: 'G1', text: 'Proposed' },
      { stage: 'prototyped', type: 'solution', subject: 'G1', text: 'Shown', demo: 'first' },
      { stage: 'prototyped', type: 'solution', subject: 'G1', text: 'Shown again', demo: 'second' },
      { stage: 'developed', type: 'solution', subject: 'G1', text: 'Merged' },
    ];
    const report = buildReport({ findings: [{ id: 'F1', grouping: 'G1' }, { id: 'F2' }], records });

    expect(clientViewOf(viewAt(report, 'developed')).changes[0]).toMatchObject({ solution: 'Merged', demo: 'second' });
    expect(clientViewOf(viewAt(report, 'triaged')).changes[0]).toMatchObject({ solution: 'Proposed', demo: null });
    expect(clientViewOf(viewAt(report, 'developed')).counts.addressed).toBe(1);
  });

  it('returns null text and no limits for a report without a client section', () => {
    const client = clientViewOf(viewAt(buildReport({ findings: [{ id: 'F1' }] })));

    expect(client).toMatchObject({ summary: null, scope: null, limits: [] });
    expect(client.findings[0]?.change).toBeNull();
  });
});

// region | Helpers

/** Returns every object key at any depth of a value. */
function collectKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectKeys);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...collectKeys(child)]);
}

/** Returns the report's values that only the developer reads: source ids, evidence paths, tickets, PRs, and files. */
function internalValuesOf(report: Report): string[] {
  const values = [
    ...report.findings.flatMap((finding) => [...finding.sources, ...finding.evidence]),
    report.subject.ticket,
    report.subject.evidenceRoot,
    report.subject.repository,
    report.subject.commit,
    ...report.records.flatMap((record) =>
      record.type === 'disposition' ? (record.ticket ?? '') : [record.pullRequest ?? '', ...(record.files ?? [])],
    ),
  ];
  return [...new Set(values.filter((value) => value !== ''))];
}

// endregion | Helpers

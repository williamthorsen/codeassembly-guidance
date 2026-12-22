import { describe, expect, it } from 'vitest';

import type { ReportRecord } from '../schema.ts';
import { buildReport } from '../test-utils/build-report.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';
import { validateReport } from '../validate.ts';

describe(validateReport, () => {
  it('returns the typed report for a valid file', () => {
    const result = validateReport(readFixtureReport());

    expect(result.ok).toBe(true);
    expect(result.ok && result.report.findings).toHaveLength(19);
  });

  it('names an unknown effect id on a finding', () => {
    const report = readFixtureReport();
    const input = { ...report, findings: report.findings.map((f, i) => (i === 3 ? { ...f, effect: 'annoys' } : f)) };

    expect(paths(validateReport(input))).toEqual(['findings[3].effect']);
  });

  it('names an effect that the vocabulary lacks', () => {
    const report = readFixtureReport();
    const input = { ...report, vocabulary: { ...report.vocabulary, effects: report.vocabulary.effects.slice(0, 3) } };

    expect(errors(validateReport(input))).toEqual([
      { path: 'vocabulary.effects', message: 'lacks the effect "polish"' },
    ]);
  });

  it('names a duplicated effect', () => {
    const report = readFixtureReport();
    const [first] = report.vocabulary.effects;
    const input = { ...report, vocabulary: { ...report.vocabulary, effects: [...report.vocabulary.effects, first] } };

    expect(paths(validateReport(input))).toEqual(['vocabulary.effects[4].id']);
  });

  it('accepts the effects in any order', () => {
    const report = readFixtureReport();
    const input = { ...report, vocabulary: { ...report.vocabulary, effects: report.vocabulary.effects.toReversed() } };

    expect(validateReport(input).ok).toBe(true);
  });

  it('rejects a disposition at a stage after triage', () => {
    const report = readFixtureReport();
    const input = { ...report, records: [{ ...report.records[0], stage: 'prototyped' }] };

    expect(paths(validateReport(input))).toEqual(['records[0].stage']);
  });

  it('rejects a grouping and an idea that share an id', () => {
    const report = readFixtureReport();
    const input = { ...report, ideas: report.ideas.map((idea, i) => (i === 1 ? { ...idea, id: 'G1' } : idea)) };

    expect(paths(validateReport(input))).toEqual(['ideas[1].id']);
  });

  it('rejects a finding that shares an id with an idea or a grouping', () => {
    const report = readFixtureReport();
    const input = {
      ...report,
      ideas: report.ideas.map((idea, i) => (i === 1 ? { ...idea, id: 'F19' } : idea)),
      groupings: [...report.groupings, { id: 'F18', title: 'A grouping named like a finding' }],
    };

    expect(errors(validateReport(input))).toEqual([
      { path: 'groupings[8].id', message: '"F18" is also a finding id' },
      { path: 'ideas[1].id', message: '"F19" is also a finding id' },
    ]);
  });

  it("rejects an id of one of the page's own elements", () => {
    const report = readFixtureReport();
    const input = { ...report, findings: report.findings.map((f, i) => (i === 0 ? { ...f, id: 'legend' } : f)) };

    expect(paths(validateReport(input))).toContain('findings[0].id');
  });

  it("rejects a grouping whose id is one of the client page's own elements", () => {
    const report = readFixtureReport();
    const input = { ...report, groupings: report.groupings.map((g, i) => (i === 0 ? { ...g, id: 'changes' } : g)) };

    expect(paths(validateReport(input))).toContain('groupings[0].id');
  });

  it('rejects an unknown key', () => {
    const report = readFixtureReport();
    const input = { ...report, subject: { ...report.subject, owner: 'someone' } };

    expect(paths(validateReport(input))).toEqual(['subject']);
  });

  it('accepts a file without a client section, and a client section without any of its fields', () => {
    const { client: _client, ...report } = readFixtureReport();

    expect(validateReport(report).ok).toBe(true);
    expect(validateReport({ ...report, client: {} }).ok).toBe(true);
  });

  it('rejects an unknown key in the client section', () => {
    const report = readFixtureReport();
    const input = { ...report, client: { ...report.client, audience: 'everyone' } };

    expect(paths(validateReport(input))).toEqual(['client']);
  });

  it('reports every shape defect in one result', () => {
    const report = readFixtureReport();
    const input = {
      ...report,
      subject: { ...report.subject, assessedOn: '18 Dec 2026' },
      useCases: report.useCases.map((u, i) => (i === 0 ? { ...u, outcome: 'passed' } : u)),
      method: '',
    };

    expect(paths(validateReport(input))).toEqual(['subject.assessedOn', 'useCases[0].outcome', 'method']);
  });

  it('reports every broken reference in one result', () => {
    const report = readFixtureReport();
    const input = {
      ...report,
      findings: report.findings.map((f, i) =>
        i === 0 ? { ...f, kind: 'quirk', grouping: 'G99', useCases: ['NR-1', 'XX-1'] } : f,
      ),
      useCases: report.useCases.map((u, i) => (i === 1 ? { ...u, lens: 'QA' } : u)),
      ideas: report.ideas.map((idea, i) => (i === 0 ? { ...idea, relates: ['F99'] } : idea)),
      groupings: [...report.groupings, report.groupings[0]],
      records: [
        { stage: 'triaged', type: 'disposition', subject: 'G42', disposition: 'deferred' },
        { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'ticket' },
      ],
    };

    expect(paths(validateReport(input))).toEqual([
      'groupings[8].id',
      'findings[0].kind',
      'findings[0].grouping',
      'findings[0].useCases[1]',
      'useCases[1].lens',
      'ideas[0].relates[0]',
      'records[0].subject',
      'records[1].ticket',
    ]);
  });

  it('accepts a record whose subject is a finding outside every grouping', () => {
    const records: ReportRecord[] = [{ stage: 'triaged', type: 'disposition', subject: 'F1', disposition: 'declined' }];

    expect(validateReport(buildReport({ findings: [{ id: 'F1' }], records })).ok).toBe(true);
  });

  it('rejects a record whose subject is a finding inside a grouping, naming the grouping', () => {
    const records: ReportRecord[] = [{ stage: 'triaged', type: 'disposition', subject: 'F1', disposition: 'declined' }];

    expect(errors(validateReport(buildReport({ findings: [{ id: 'F1', grouping: 'G2' }], records })))).toEqual([
      { path: 'records[0].subject', message: 'names the finding "F1", which takes the status of its grouping "G2"' },
    ]);
  });

  it('rejects a file that is not an object', () => {
    expect(paths(validateReport([]))).toEqual(['(root)']);
  });
});

// region | Helpers

/** Returns the errors of a failed validation, failing the test when the validation passed. */
function errors(result: ReturnType<typeof validateReport>) {
  if (result.ok) {
    throw new Error('expected the validation to fail');
  }
  return result.errors;
}

/** Returns the field paths of a failed validation's errors. */
function paths(result: ReturnType<typeof validateReport>): string[] {
  return errors(result).map((error) => error.path);
}

// endregion | Helpers

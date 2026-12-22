import { describe, expect, it } from 'vitest';

import { groupBy, isStageReached, latestStage, viewAt } from '../model.ts';
import type { ReportRecord, StageId } from '../schema.ts';
import { buildReport } from '../test-utils/build-report.ts';
import { readFixtureReport } from '../test-utils/fixture-report.ts';

describe(viewAt, () => {
  it('ranks findings by effect, then by reach, then by id in numeric order', () => {
    const report = buildReport({
      findings: [
        { id: 'F10', effect: 'slows', useCases: ['NR-1'] },
        { id: 'F2', effect: 'slows', useCases: ['WR-1'] },
        { id: 'F3', effect: 'slows', useCases: ['NR-1', 'NR-2'] },
        { id: 'F4', effect: 'polish', useCases: ['NR-1', 'NR-2', 'WR-1'] },
        { id: 'F5', effect: 'blocks' },
      ],
    });

    expect(viewAt(report).findings.map((finding) => finding.id)).toEqual(['F5', 'F3', 'F2', 'F10', 'F4']);
  });

  it('follows the effect order that the vocabulary supplies', () => {
    const report = buildReport({
      findings: [
        { id: 'F1', effect: 'blocks' },
        { id: 'F2', effect: 'polish' },
      ],
    });
    report.vocabulary.effects.reverse();

    expect(viewAt(report).findings.map((finding) => finding.id)).toEqual(['F2', 'F1']);
  });

  it('computes reach as the number of use cases and lenses from the sources', () => {
    const report = buildReport({
      findings: [{ id: 'F1', useCases: ['NR-1', 'WR-1'], sources: ['NR3', 'WR1', 'developer'] }],
    });

    const [finding] = viewAt(report).findings;

    expect(finding).toMatchObject({ reach: 2, lenses: ['NR', 'WR'] });
  });

  it('lists each use case with the findings reported in its flow, in rank order', () => {
    const report = buildReport({
      findings: [
        { id: 'F1', effect: 'polish', useCases: ['NR-1'] },
        { id: 'F2', effect: 'blocks', useCases: ['NR-1', 'NR-2'] },
      ],
    });

    expect(viewAt(report).useCases.map((useCase) => useCase.findings)).toEqual([['F2', 'F1'], ['F2'], []]);
  });

  it('counts findings, use cases, and ideas, with zero for every absent effect, status, and outcome', () => {
    const report = buildReport({
      findings: [{ id: 'F1', effect: 'blocks' }, { id: 'F2' }, { id: 'F3' }],
    });

    expect(viewAt(report).counts).toEqual({
      findings: 3,
      ideas: 1,
      useCases: 3,
      byEffect: { blocks: 1, slows: 2, confuses: 0, polish: 0 },
      byStatus: { open: 3, planned: 0, prototyped: 0, fixed: 0, deferred: 0, declined: 0 },
      byOutcome: { failed: 1, friction: 1, completed: 1, 'not-exercised': 0 },
    });
  });

  it('derives the title from the product', () => {
    expect(viewAt(buildReport({ findings: [] })).title).toBe('Sample page: Usability report');
  });

  describe('without stage records', () => {
    const view = viewAt(buildReport({ findings: [{ id: 'F1', grouping: 'G1' }, { id: 'F2' }] }));

    it('is at the assessed stage', () => {
      expect(view.stage).toBe('assessed');
    });

    it('leaves every grouping, idea, and finding open, without a disposition or a solution', () => {
      expect(view.groupings[0]).toMatchObject({ disposition: null, solutions: [], solution: null, status: 'open' });
      expect(view.ideas[0]).toMatchObject({ status: 'open' });
      expect(view.findings.map((finding) => finding.status)).toEqual(['open', 'open']);
    });
  });

  describe('with records of every stage', () => {
    const report = readFixtureReport();

    it('derives each status from the records at or before the stage', () => {
      const statuses = (stage: Parameters<typeof viewAt>[1]) =>
        Object.fromEntries(viewAt(report, stage).groupings.map((grouping) => [grouping.id, grouping.status]));

      expect(statuses('assessed')).toMatchObject({ G1: 'open', G2: 'open', G8: 'open' });
      expect(statuses('triaged')).toMatchObject({ G1: 'planned', G2: 'planned', G8: 'deferred' });
      expect(statuses('prototyped')).toMatchObject({ G1: 'prototyped', G2: 'prototyped', G6: 'planned' });
      expect(statuses('developed')).toMatchObject({ G1: 'fixed', G2: 'prototyped', G7: 'fixed', G8: 'deferred' });
    });

    it('keeps the proposed solution at triage without changing the status', () => {
      const [grouping] = viewAt(report, 'triaged').groupings;

      expect(grouping).toMatchObject({ id: 'G1', status: 'planned', solution: { stage: 'triaged' } });
      expect(grouping?.disposition).toMatchObject({ disposition: 'ticket', ticket: '#431' });
    });

    it('lists the solutions in stage order and takes the latest as the solution', () => {
      const [grouping] = viewAt(report, 'developed').groupings;

      expect(grouping?.solutions.map((solution) => solution.stage)).toEqual(['triaged', 'prototyped', 'developed']);
      expect(grouping?.solution?.pullRequest).toBe('#441');
    });

    it('gives each finding its grouping status and counts the statuses', () => {
      const view = viewAt(report, 'developed');

      expect(view.findings.find((finding) => finding.id === 'F01')?.status).toBe('fixed');
      expect(view.counts.byStatus.fixed).toBe(view.findings.filter((finding) => finding.status === 'fixed').length);
      expect(view.counts.byStatus.fixed).toBeGreaterThan(0);
    });

    it('derives an idea status from its disposition', () => {
      const ideas = Object.fromEntries(viewAt(report).ideas.map((idea) => [idea.id, idea.status]));

      expect(ideas).toMatchObject({ I03: 'planned', I13: 'declined', I01: 'open' });
    });
  });

  it('reads the records by stage, not by file order', () => {
    const records: ReportRecord[] = [
      { stage: 'developed', type: 'solution', subject: 'G1', text: 'Built.' },
      { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'ticket', ticket: '#5' },
    ];
    const report = buildReport({ findings: [{ id: 'F1', grouping: 'G1' }], records });

    expect(viewAt(report, 'developed').groupings[0]?.status).toBe('fixed');
    expect(viewAt(report, 'triaged').groupings[0]?.status).toBe('planned');
  });

  it('takes the later of two dispositions at one stage', () => {
    const records: ReportRecord[] = [
      { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'deferred' },
      { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'declined' },
    ];

    expect(viewAt(buildReport({ findings: [], records })).groupings[0]?.status).toBe('declined');
  });

  it('leaves a finding without a grouping open when no record names it', () => {
    const records: ReportRecord[] = [{ stage: 'developed', type: 'solution', subject: 'G1', text: 'Built.' }];
    const report = buildReport({ findings: [{ id: 'F1' }], records });

    expect(viewAt(report).findings[0]?.status).toBe('open');
  });

  it('derives the status of a finding without a grouping from its own records', () => {
    const records: ReportRecord[] = [
      { stage: 'triaged', type: 'disposition', subject: 'F1', disposition: 'ticket', ticket: '#7' },
      { stage: 'triaged', type: 'disposition', subject: 'F2', disposition: 'declined', note: 'Out of scope.' },
      { stage: 'developed', type: 'solution', subject: 'F1', text: 'Merged.', pullRequest: '#8' },
    ];
    const report = buildReport({ findings: [{ id: 'F1' }, { id: 'F2' }], records });
    const statusAt = (stage: StageId) => viewAt(report, stage).findings.map((finding) => finding.status);

    expect(statusAt('triaged')).toEqual(['planned', 'declined']);
    expect(statusAt('developed')).toEqual(['fixed', 'declined']);
  });

  it('does not change the view at an earlier stage when a later record is appended', () => {
    const report = readFixtureReport();
    const triagedBefore = structuredClone(viewAt(report, 'triaged'));
    const developedBefore = structuredClone(viewAt(report, 'developed'));

    report.records.push({ stage: 'developed', type: 'solution', subject: 'G2', text: 'Merged.', pullRequest: '#450' });

    expect(viewAt(report, 'triaged')).toEqual(triagedBefore);
    expect(viewAt(report, 'developed')).not.toEqual(developedBefore);
    expect(viewAt(report, 'developed').groupings[1]?.status).toBe('fixed');
  });
});

describe(latestStage, () => {
  it('returns assessed for a report without records', () => {
    expect(latestStage({ records: [] })).toBe('assessed');
  });

  it('returns the highest stage among the records, wherever it appears', () => {
    const records: ReportRecord[] = [
      { stage: 'prototyped', type: 'solution', subject: 'G1', text: 'A prototype.' },
      { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'deferred' },
    ];

    expect(latestStage({ records })).toBe('prototyped');
  });
});

describe(isStageReached, () => {
  it('reaches every stage at or before the latest one', () => {
    const records: ReportRecord[] = [
      { stage: 'triaged', type: 'disposition', subject: 'G1', disposition: 'deferred' },
      { stage: 'developed', type: 'solution', subject: 'G1', text: 'Merged.' },
    ];
    const report = { records };

    expect(isStageReached(report, 'prototyped')).toBe(true);
    expect(isStageReached({ records: records.slice(0, 1) }, 'prototyped')).toBe(false);
  });
});

describe(groupBy, () => {
  it('keeps first-appearance order and files an item under each of its keys', () => {
    const groups = groupBy(['a1', 'b1', 'a2'], (item) => (item === 'b1' ? ['b', 'a'] : item.slice(0, 1)));

    expect([...groups]).toEqual([
      ['a', ['a1', 'b1', 'a2']],
      ['b', ['b1']],
    ]);
  });
});

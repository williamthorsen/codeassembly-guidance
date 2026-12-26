import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { SecondSource } from '../finding-schemas.ts';
import { writeRefuterInput } from '../merge.ts';
import { readReview } from '../review.ts';
import { readJsonFile } from '../run-files.ts';
import { countSecondSources, describeSecondSource } from '../second-source.ts';
import { buildThemeFinding } from '../test-utils/themes-fixture.ts';
import {
  buildBillingAggregate,
  buildDumpFinding,
  DUMP_SOURCE_ID,
  makeTwoSourceRun,
  SUPPORTING_AGGREGATE,
  writeDumpAggregates,
} from '../test-utils/two-source-run.ts';

const THEME_REFERENCE = { source: 'intercom', theme: 'T01' };

const UNKNOWN_FIGURE: SecondSource = {
  ...SUPPORTING_AGGREGATE,
  evidence: [{ source: DUMP_SOURCE_ID, question: 'FA-1-01', figure: 'refunds' }],
};

/** Second-source results of the theme finding `PN-F01` that the run does not support, each with its refusal. */
const UNSUPPORTED_RESULTS: Array<[string, string, SecondSource]> = [
  ['a source that the finding itself cites', 'same-source', { ...SUPPORTING_AGGREGATE, evidence: [THEME_REFERENCE] }],
  [
    'an aggregate without an answer',
    'unanswered-evidence',
    {
      ...SUPPORTING_AGGREGATE,
      evidence: [
        {
          source: DUMP_SOURCE_ID,
          question: 'FA-1-02',
          figure: 'invoices-corrected',
        },
      ],
    },
  ],
  ['a figure that the answer does not contain', 'unknown-evidence', UNKNOWN_FIGURE],
  [
    'a table that the answer does not contain',
    'unknown-evidence',
    {
      ...SUPPORTING_AGGREGATE,
      evidence: [{ source: DUMP_SOURCE_ID, question: 'FA-1-01', table: 'by-plan' }],
    },
  ],
  ['a feature area outside the list of the inputs', 'unknown-area', { ...SUPPORTING_AGGREGATE, value: 'onboarding' }],
];

describe('readReview with second-source results', () => {
  it('accepts a result that cites an answered aggregate of a source that the finding does not cite', () => {
    const runDir = makeTwoSourceRun({ 'PN-F01': SUPPORTING_AGGREGATE });

    expect(readReview(runDir)[0]?.refutation.secondSource).toEqual(SUPPORTING_AGGREGATE);
  });

  it.each(UNSUPPORTED_RESULTS)('refuses a result that cites %s', (_label, code, secondSource) => {
    const runDir = makeTwoSourceRun({ 'PN-F01': secondSource });

    expect(() => readReview(runDir)).toThrow(expect.objectContaining({ code }));
  });

  it('refuses a result that cites a theme which the theme file does not contain', () => {
    const secondSource = {
      ...SUPPORTING_AGGREGATE,
      evidence: [{ source: 'intercom', theme: 'T09' }],
    };
    const runDir = makeTwoSourceRun({ 'FA-F01': secondSource }, [buildDumpFinding()]);

    expect(() => readReview(runDir)).toThrow(expect.objectContaining({ code: 'unknown-theme' }));
  });

  it('leaves a period or a plan value unchecked', () => {
    const secondSource = {
      ...SUPPORTING_AGGREGATE,
      dimension: 'period',
      value: '2026-03',
    } as const;
    const runDir = makeTwoSourceRun({ 'PN-F01': secondSource });

    expect(readReview(runDir)).toHaveLength(1);
  });

  it('names the finding and the cited item in a refusal, and not a value of the answer', () => {
    const runDir = makeTwoSourceRun({ 'PN-F01': UNKNOWN_FIGURE });

    expect(() => readReview(runDir)).toThrow(/PN-F01 cites the figure refunds of app-dump FA-1-01/);
  });
});

describe(countSecondSources, () => {
  it('counts the results of each kind', () => {
    const contradicting = {
      ...SUPPORTING_AGGREGATE,
      result: 'contradicts',
    } as const;
    const findings = [buildThemeFinding(), buildThemeFinding({ id: 'PN-F02' }), buildThemeFinding({ id: 'PN-F03' })];
    const runDir = makeTwoSourceRun({ 'PN-F01': SUPPORTING_AGGREGATE, 'PN-F02': contradicting }, findings);

    const refutations = readReview(runDir).map((entry) => entry.refutation);

    expect(countSecondSources(refutations)).toEqual({
      supports: 1,
      contradicts: 1,
      cannotTest: 1,
    });
  });
});

describe(describeSecondSource, () => {
  it('states the result, the dimension with its value, the cited figure, and the argument', () => {
    const runDir = makeTwoSourceRun();

    expect(describeSecondSource(runDir, 'PN-F01', SUPPORTING_AGGREGATE)).toBe(
      `supports, by feature-area billing: app-dump FA-1-01 (invoices-corrected). ${SUPPORTING_AGGREGATE.argument}`,
    );
  });

  it("states a cited theme's count against the customer conversations", () => {
    const runDir = makeTwoSourceRun({}, [buildDumpFinding()]);
    const secondSource = {
      ...SUPPORTING_AGGREGATE,
      evidence: [THEME_REFERENCE],
    };

    expect(describeSecondSource(runDir, 'FA-F01', secondSource)).toContain('12 of 48 customer conversations');
  });

  it('states only the argument of a result that could not be tested', () => {
    const secondSource = {
      result: 'cannot-test',
      argument: 'Only support records refunds.',
    } as const;

    expect(describeSecondSource('unused', 'PN-F01', secondSource)).toBe('cannot-test. Only support records refunds.');
  });
});

describe('writeRefuterInput with a second source', () => {
  it("lists the other sources, the finding's areas, and the answered aggregates in those areas", () => {
    const runDir = makeTwoSourceRun();
    writeDumpAggregates(runDir, [
      buildBillingAggregate(),
      buildBillingAggregate({ id: 'FA-1-02', area: 'reports' }),
      buildBillingAggregate({ id: 'FA-1-03', area: null }),
    ]);

    expect(readRefuterInput(runDir)).toEqual([
      expect.objectContaining({
        id: 'PN-F01',
        otherSources: [
          { id: 'billing', domain: 'billing', kind: 'relay' },
          { id: DUMP_SOURCE_ID, domain: 'application', kind: 'file' },
        ],
        areas: ['billing'],
        candidates: [
          {
            source: DUMP_SOURCE_ID,
            aggregates: [{ question: 'FA-1-01', area: 'billing' }],
            themes: [],
          },
        ],
      }),
    ]);
  });

  it('lists the themes in the areas of a finding that cites an aggregate', () => {
    const runDir = makeTwoSourceRun({}, [buildDumpFinding()]);

    expect(readRefuterInput(runDir)[0]).toMatchObject({
      areas: ['billing'],
      candidates: [
        {
          source: 'intercom',
          aggregates: [],
          themes: [{ theme: 'T01', area: 'billing' }],
        },
      ],
    });
  });

  it('leaves out an aggregate that was not answered', () => {
    const runDir = makeTwoSourceRun();
    writeDumpAggregates(runDir, [buildBillingAggregate()], 'unanswered');

    expect(readRefuterInput(runDir)[0]).toMatchObject({
      areas: ['billing'],
      candidates: [],
    });
  });
});

// region | Helpers

/** Writes the refuter's input of a run and returns its findings. */
function readRefuterInput(runDir: string): unknown[] {
  writeRefuterInput(runDir);
  const schema = z.object({ findings: z.array(z.unknown()) });
  return readJsonFile(path.join(runDir, 'refuter-input.json'), schema, 'missing-findings').findings;
}

// endregion | Helpers

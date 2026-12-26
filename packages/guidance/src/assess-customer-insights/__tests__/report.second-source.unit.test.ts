import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CLIENT_SECOND_SOURCE } from '../client-second-source.ts';
import type { SecondSource } from '../finding-schemas.ts';
import { renderReport } from '../report.ts';
import { buildAnswer, buildQuestion, writeRound } from '../test-utils/run-fixture.ts';
import { confirmFindings, makeTwoSourceRun, SUPPORTING_AGGREGATE } from '../test-utils/two-source-run.ts';

const DATA = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights');
const BRIEF = path.join(DATA, 'brief.md');
const CLIENT_TEMPLATE = path.join(DATA, 'report-templates/client.md');
const RELAY_FIGURE = { source: 'billing', question: 'RC-1-01', figure: 'paying' };
const TEMPLATE = path.join(DATA, 'report-templates/default.md');
const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('renderReport with second-source results', () => {
  it("states a ranked finding's second-source result among its details", () => {
    const report = render(makeReportableRun(SUPPORTING_AGGREGATE));

    expect(report).toContain(
      '- **Second source**: supports, by feature-area billing: app-dump FA-1-01 (invoices-corrected).',
    );
  });

  it.each([
    ['argument', { ...SUPPORTING_AGGREGATE, argument: 'Confirmed by marigold@example.org.' }],
    ['value', { ...SUPPORTING_AGGREGATE, dimension: 'plan', value: 'marigold@example.org' }],
  ] as const)('refuses a second-source %s that contains an email', (_field, secondSource) => {
    const runDir = makeReportableRun(secondSource);

    expect(() => render(runDir)).toThrow(expect.objectContaining({ code: 'personal-data' }));
  });
});

describe('the client report with second-source results', () => {
  it('names the sources that agree once each, in the order of their first citation, and the dimension', () => {
    const secondSource: SecondSource = {
      ...SUPPORTING_AGGREGATE,
      evidence: [...SUPPORTING_AGGREGATE.evidence, RELAY_FIGURE, ...SUPPORTING_AGGREGATE.evidence],
    };

    const runDir = makeReportableRun(secondSource);
    const question = buildQuestion();
    writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });

    expect(readSecondSourceRow(runDir)).toBe('Agrees with App database, Billing agent, by feature area');
  });

  it('states that a contradicting source disagrees', () => {
    const runDir = makeReportableRun({
      ...SUPPORTING_AGGREGATE,
      result: 'contradicts',
      dimension: 'plan',
      value: 'Annual',
    });

    expect(readSecondSourceRow(runDir)).toBe('Disagrees with App database, by plan');
  });

  it('states that a finding was not tested, without the argument', () => {
    const runDir = makeReportableRun({ result: 'cannot-test', argument: 'Only support records refunds.' });

    expect(readSecondSourceRow(runDir)).toBe(CLIENT_SECOND_SOURCE.definitions['cannot-test'].phrase);
  });
});

// region | Helpers

/** Creates a two-source run whose one finding has that second-source result and is confirmed. */
function makeReportableRun(secondSource: SecondSource): string {
  const runDir = makeTwoSourceRun({ 'PN-F01': secondSource });
  confirmFindings(runDir, ['PN-F01']);
  return runDir;
}

/** Renders the run's client page and returns the value of its one finding's "Second source" row. */
function readSecondSourceRow(runDir: string): string {
  const { path: file } = renderReport({ runDir, templatePath: CLIENT_TEMPLATE, briefPath: BRIEF, now: NOW });
  const row = /<dt>Second source<\/dt>\s*<dd>(.*?)<\/dd>/.exec(readFileSync(file, 'utf8'));
  if (row?.[1] === undefined) throw new Error('the page does not contain a "Second source" row');
  return row[1];
}

/** Renders the run's report with the default template and returns its text. */
function render(runDir: string): string {
  return readFileSync(renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path, 'utf8');
}

// endregion | Helpers

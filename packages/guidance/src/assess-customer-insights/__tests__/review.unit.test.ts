import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { writeCoverage } from '../coverage.ts';
import { LensFindingsSchema } from '../finding-schemas.ts';
import { mergeFindings, writeRefuterInput } from '../merge.ts';
import { writeQueue } from '../queue.ts';
import { renderReport } from '../report.ts';
import { readJsonFile, writeJsonFile } from '../run-files.ts';
import type { Answers } from '../schemas.ts';
import { buildAggregate, buildAggregatePlan } from '../test-utils/aggregate-plan.ts';
import { buildReportNotes } from '../test-utils/report-notes.ts';
import { confirmEveryFinding, makeAnsweredRun, makeReviewedRun, writeReportNotes } from '../test-utils/reviewed-run.ts';
import { buildFinding, writeInputs } from '../test-utils/run-fixture.ts';

const BRIEF = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/brief.md');
const TEMPLATE = path.join(
  import.meta.dirname,
  '../../../content/skills/_data/customer-insights/report-templates/default.md',
);
const NOW = new Date('2026-12-18T12:00:00.000Z');
const APP_DUMP =
  '{ id: app-dump, kind: file, domain: application, name: App database dump, access: ~/dumps/app.pgsql, format: postgres-plain }';
const AGGREGATE_EVIDENCE = [{ source: 'app-dump', question: 'AC-1-01', figure: 'signed-up' }];
const PLAN_TABLE = {
  name: 'paying-by-plan',
  rows: ['2026-01', '2026-02'],
  columns: ['Monthly', 'Annual'],
  values: [
    [40, 12],
    [38, null],
  ],
  counts: 'customers' as const,
};

describe(mergeFindings, () => {
  it('joins a named group under its lowest ID and keeps every source ID', () => {
    const runDir = makeAnsweredRun([
      buildFinding({ id: 'RC-F02' }),
      buildFinding({ id: 'RC-F01' }),
      buildFinding({ id: 'RC-F03' }),
    ]);

    const merged = mergeFindings({ runDir, joins: [['RC-F03', 'RC-F01']] });

    expect(merged.map((finding) => [finding.id, finding.sources])).toEqual([
      ['RC-F01', ['RC-F01', 'RC-F03']],
      ['RC-F02', ['RC-F02']],
    ]);
  });

  it('refuses a finding that cites a question without an answer', () => {
    const runDir = makeAnsweredRun([
      buildFinding({ evidence: [{ source: 'billing', question: 'RC-1-07', figure: 'paying' }] }),
    ]);

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(
      expect.objectContaining({ code: 'unanswered-evidence' }),
    );
  });

  it('accepts a finding that cites an answered aggregate', () => {
    const runDir = makeAnsweredRun([buildFinding({ evidence: AGGREGATE_EVIDENCE })]);
    writeAggregates(runDir, 'answered');

    expect(mergeFindings({ runDir, joins: [] }).map((finding) => finding.id)).toEqual(['RC-F01']);
  });

  it('refuses a finding that cites a declined aggregate', () => {
    const runDir = makeAnsweredRun([buildFinding({ evidence: AGGREGATE_EVIDENCE })]);
    writeAggregates(runDir, 'declined');

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(
      expect.objectContaining({ code: 'unanswered-evidence', message: expect.stringContaining('app-dump AC-1-01') }),
    );
  });

  it('accepts a finding that cites a table, one of its rows, and one of its cells', () => {
    const cite = { source: 'billing', question: 'RC-1-01', table: 'paying-by-plan' };
    const runDir = makeAnsweredRun(
      [buildFinding({ evidence: [cite, { ...cite, row: '2026-01' }, { ...cite, row: '2026-01', column: 'Annual' }] })],
      [PLAN_TABLE],
    );

    expect(mergeFindings({ runDir, joins: [] })).toHaveLength(1);
  });

  it.each([
    ['a figure', { figure: 'churned' }, 'the figure churned'],
    ['a table', { table: 'churn-by-plan' }, 'the table churn-by-plan'],
    ['a row', { table: 'paying-by-plan', row: '2026-03' }, 'the row "2026-03" of paying-by-plan'],
    ['a column', { table: 'paying-by-plan', column: 'annual' }, 'the column "annual" of paying-by-plan'],
  ])('refuses a finding that cites %s which its answer does not contain', (_case, part, named) => {
    const runDir = makeAnsweredRun(
      [buildFinding({ evidence: [{ source: 'billing', question: 'RC-1-01', ...part }] })],
      [PLAN_TABLE],
    );

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(
      expect.objectContaining({ code: 'unknown-evidence', message: expect.stringContaining(named) }),
    );
  });

  it('refuses while a lens lists as untested an entry that the run routed to a source, unless that is accepted', () => {
    const runDir = makeAnsweredRun([buildFinding()], [], [{ entry: 'RC02', missing: 'Paying accounts per plan.' }]);
    writeCoverage({ runDir, briefPath: BRIEF });

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(
      expect.objectContaining({ code: 'untestable-entries', message: expect.stringContaining('RC02') }),
    );
    expect(mergeFindings({ runDir, joins: [], acceptUntestable: true })).toHaveLength(1);
  });

  it('refuses unknown evidence before it refuses an untested entry', () => {
    const runDir = makeAnsweredRun(
      [buildFinding({ evidence: [{ source: 'billing', question: 'RC-1-01', figure: 'churned' }] })],
      [],
      [{ entry: 'RC02', missing: 'Paying accounts per plan.' }],
    );
    writeCoverage({ runDir, briefPath: BRIEF });

    expect(() => mergeFindings({ runDir, joins: [] })).toThrow(expect.objectContaining({ code: 'unknown-evidence' }));
  });

  it('refuses a join that names an ID that no lens reported', () => {
    const runDir = makeAnsweredRun([buildFinding()]);

    expect(() => mergeFindings({ runDir, joins: [['RC-F01', 'RC-F09']] })).toThrow(
      expect.objectContaining({ code: 'invalid-args' }),
    );
  });
});

describe(writeRefuterInput, () => {
  it("leaves out each finding's evidence strength and the lens's reasoning", () => {
    const runDir = makeAnsweredRun([buildFinding()]);
    mergeFindings({ runDir, joins: [] });

    writeRefuterInput(runDir);

    const input = readFileSync(path.join(runDir, 'refuter-input.json'), 'utf8');
    expect(input).not.toContain('strength');
    expect(input).not.toContain('testsConsidered');
    expect(input).toContain('Monthly plans churn faster');
  });
});

describe(writeQueue, () => {
  it('refuses a finding that the refutation does not cover', () => {
    const runDir = makeAnsweredRun([buildFinding()]);
    mergeFindings({ runDir, joins: [] });
    writeJsonFile(path.join(runDir, 'refutation.json'), { refutations: [] });

    expect(() => writeQueue(runDir)).toThrow(expect.objectContaining({ code: 'missing-refutation' }));
  });

  it('lists each finding with its refutation and recommendation', () => {
    const runDir = makeReviewedRun();

    expect(writeQueue(runDir)).toEqual({ findings: 2, openFlags: 0, withoutRecommendation: 0, excerpts: 0 });
    const queue = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(queue).toContain(
      '### RC-F01: Monthly plans churn faster than annual plans.\n\n- **Meaning**: Of 100 monthly customers, 62 still paid after six months; of 100 annual customers, 88 did.\n',
    );
    expect(queue).toContain('- **Evidence strength**: lens moderate, refuter weak');
  });

  it('shows a recommended meaning beside the recommended claim', () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'recommendations.json'), {
      recommendations: [
        { finding: 'RC-F01', disposition: 'confirmed', reason: 'Plausible.' },
        {
          finding: 'MP-F01',
          disposition: 'changed',
          claim: 'Annual plans have a higher list price.',
          meaning: 'An annual plan lists at 120, against 12 a month.',
          reason: 'The figures show the price only.',
        },
      ],
    });

    writeQueue(runDir);

    expect(readFileSync(path.join(runDir, 'queue.md'), 'utf8')).toContain(
      'claim "Annual plans have a higher list price.", meaning "An annual plan lists at 120, against 12 a month.": The figures show the price only.',
    );
  });

  it("refuses a changed recommendation that keeps the lens's strength, impact, claim, and meaning", () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'recommendations.json'), {
      recommendations: [
        { finding: 'RC-F01', disposition: 'confirmed', reason: 'Plausible.' },
        { finding: 'MP-F01', disposition: 'changed', strength: 'moderate', reason: 'Restates the lens.' },
      ],
    });

    expect(() => writeQueue(runDir)).toThrow(expect.objectContaining({ code: 'unchanged-finding' }));
  });
});

describe(renderReport, () => {
  it('refuses a finding that the developer has not disposed of', () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        { finding: 'RC-F01', disposition: 'confirmed', reason: 'Matches the billing export.', asRecommended: true },
      ],
    });

    expect(() => renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'undisposed-finding' }),
    );
  });

  it("refuses a changed disposition that keeps the lens's strength, impact, claim, and meaning", () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'MP-F01',
          disposition: 'changed',
          strength: 'moderate',
          impact: 'medium',
          reason: 'Restates the lens.',
          asRecommended: true,
        },
        { finding: 'RC-F01', disposition: 'confirmed', reason: 'Matches the billing export.', asRecommended: true },
      ],
    });

    expect(() => renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'unchanged-finding' }),
    );
  });

  it('refuses report notes that cite a rejected finding, without writing the report', () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        { finding: 'MP-F01', disposition: 'confirmed', reason: 'Checked.', asRecommended: true },
        { finding: 'RC-F01', disposition: 'rejected', reason: 'The window is one season.', asRecommended: true },
      ],
    });

    expect(() => renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'unknown-finding' }),
    );
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });

  it('ranks the confirmed and changed findings, and lists the rejected ones apart', () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'MP-F01',
          disposition: 'changed',
          strength: 'strong',
          reason: 'Reconciled in round 2.',
          asRecommended: false,
        },
        { finding: 'RC-F01', disposition: 'rejected', reason: 'The window is one season.', asRecommended: true },
      ],
    });
    writeReportNotes(runDir, ['MP-F01']);

    const result = renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW });

    expect(result).toMatchObject({ ranked: 1, rejected: 1 });
    const report = readFileSync(result.path, 'utf8');
    const [ranked, appendix] = report.split('### Other findings, as disposed', 2);
    expect(ranked).toContain('| MP-F01 |');
    expect(ranked).toContain('| strong | medium | 6 |');
    expect(ranked).not.toContain('RC-F01');
    expect(appendix).toContain(
      'RC-F01: Monthly plans churn faster than annual plans. Rejected: The window is one season.',
    );
    expect(report).toContain('**Customer**: the paying account.');
  });

  it("shows a changed disposition's restated claim in the summary and the heading, with the lens's claim beneath", () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'MP-F01',
          disposition: 'changed',
          claim: 'Annual plans have a higher list price.',
          meaning: 'An annual plan lists at 120, against 12 a month.',
          reason: 'The figures compare prices, not revenue.',
          asRecommended: true,
        },
        { finding: 'RC-F01', disposition: 'confirmed', reason: 'Matches the billing export.', asRecommended: true },
      ],
    });

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain('| MP-F01 | Annual plans have a higher list price. |');
    expect(report).toContain(
      "### MP-F01: Annual plans have a higher list price.\n\nAn annual plan lists at 120, against 12 a month.\n\n- **Lens's claim**: ",
    );
    expect(report).toContain(
      '### RC-F01: Monthly plans churn faster than annual plans.\n\nOf 100 monthly customers, 62 still paid after six months; of 100 annual customers, 88 did.\n\n- **Metric**: ',
    );
  });

  it("shows a disposition's meaning in place of the lens's when the claim stays", () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'MP-F01',
          disposition: 'changed',
          meaning: 'Of 100 monthly customers, 38 stopped paying within six months.',
          reason: 'The lens stated the base loosely.',
          asRecommended: false,
        },
        { finding: 'RC-F01', disposition: 'confirmed', reason: 'Matches the billing export.', asRecommended: true },
      ],
    });

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain(
      '### MP-F01: Monthly plans churn faster than annual plans.\n\nOf 100 monthly customers, 38 stopped paying within six months.\n\n- **Metric**: ',
    );
  });

  it('refuses a notes section that the template does not place, without writing the report', () => {
    const runDir = makeReviewedRun();
    confirmEveryFinding(runDir);
    writeJsonFile(
      path.join(runDir, 'report-notes.json'),
      buildReportNotes(['RC-F01', 'MP-F01'], { sections: { method: 'We read the billing export.' } }),
    );

    expect(() => renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining('method') }),
    );
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(false);
  });

  it("shows the notes' client texts, each in its section", () => {
    const runDir = makeReviewedRun();
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(readSection(report, 'Answers to the research questions')).toContain(
      '### Why do customers leave?\n\nMonthly customers leave sooner.\n\n- RC-F01: Monthly plans churn faster than annual plans.',
    );
    expect(readSection(report, 'Answers to the research questions')).toContain(
      'The data could not answer this.\n\nNo finding supports this answer.',
    );
    expect(readSection(report, 'Detailed findings')).toContain('- **Caveat**: The window covers one season.');
    expect(readSection(report, 'Detailed findings')).toContain('- **Caveat**: none');
    expect(readSection(report, 'Terms')).toContain(
      '### Terms of this study\n\n- **live customers**: Accounts with an active subscription. (RC-F01)\n\n### Terms of the procedure',
    );
    expect(readSection(report, 'Recommendations')).toBe(
      '- Offer an annual plan at signup. (rests on RC-F01)\n- Ask for 12 months of data.',
    );
    const limitations = readSection(report, 'Limitations and open questions');
    expect(limitations).toContain('### Study limitations\n\n- The data covers six months.');
    expect(limitations).toContain('### Open questions for the product owner\n\n- Does a trial count as a customer?');
    expect(limitations).toContain(
      '### Open questions for a source\n\n- Which price did churned customers pay? (affects RC-F01)',
    );
  });

  it('renders a template that does not place the research questions', () => {
    const runDir = makeReviewedRun();
    confirmEveryFinding(runDir);
    const templatePath = path.join(runDir, 'template.md');
    writeFileSync(
      templatePath,
      readFileSync(TEMPLATE, 'utf8').replace(
        '## Answers to the research questions\n\n<!-- report:research-questions -->\n\n',
        '',
      ),
    );

    const report = readFileSync(renderReport({ runDir, templatePath, briefPath: BRIEF, now: NOW }).path, 'utf8');

    expect(report).not.toContain('Why do customers leave?');
    expect(report).toContain('## Executive summary\n\nAnnual plans retain better.\n\n## Context');
  });

  it('lists a file source without a readable format among the limitations as set aside', () => {
    const runDir = makeReviewedRun();
    writeInputs(runDir, [
      '{ id: app-dump, kind: file, domain: application, name: App database dump, access: ~/dumps/app.pgsql }',
    ]);
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain('- App database dump (file, ~/dumps/app.pgsql): the helper cannot read its format.');
    expect(report).toContain('**Sources**: Billing agent (billing, relay), App database dump (application, file)');
  });

  it("lists a readable dump's aggregates in the question log, and does not set the dump aside", () => {
    const runDir = makeReviewedRun();
    writeInputs(runDir, [APP_DUMP]);
    writeAggregates(runDir, 'answered', [
      buildAggregate(),
      buildAggregate({ id: 'AC-1-02', text: 'How many users signed up per month?' }),
    ]);
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain('| app-dump | - | AC-1-01 | How many users signed up? | answered | none |');
    expect(report).toContain('| app-dump | - | AC-1-02 | How many users signed up per month? | not computed | none |');
    expect(report).toContain('### Sources set aside\n\nNone.');
  });

  it('lists among the limitations each lens entry that the run could not ask or read a source about', () => {
    const runDir = makeReviewedRun();
    const inputsPath = path.join(runDir, 'inputs.md');
    writeFileSync(
      inputsPath,
      readFileSync(inputsPath, 'utf8').replace('lenses/retention-and-churn.md', 'lenses/feature-adoption.md'),
    );
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain(
      '- FA01 (Feature adoption: Use per feature area), which the domain application can answer.',
    );
  });

  it('lists among the limitations each entry that a lens could not test although the run routed it to a source', () => {
    const runDir = makeReviewedRun();
    const lensPath = path.join(runDir, 'lenses', 'retention-and-churn.json');
    writeJsonFile(lensPath, {
      ...readJsonFile(lensPath, LensFindingsSchema, 'missing'),
      untested: [{ entry: 'RC02', missing: 'Paying accounts per plan and month.' }],
    });
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain(
      '### Lens entries that a lens could not test\n\n- RC02 (Retention and churn): Paying accounts per plan and month.',
    );
  });

  it('lists among the limitations each lens of the inputs without a findings file, and not a lens that reported', () => {
    const runDir = makeReviewedRun();
    const inputsPath = path.join(runDir, 'inputs.md');
    writeFileSync(
      inputsPath,
      readFileSync(inputsPath, 'utf8').replace(
        'lenses: [lenses/retention-and-churn.md]',
        'lenses: [lenses/retention-and-churn.md, lenses/segments.md]',
      ),
    );
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );
    const [, unreported] = /### Lenses that did not report\n\n(.*?)\n\n###/s.exec(report) ?? [];

    expect(unreported).toBe(
      '- Segments: the run did not read the answers through this lens, so the report does not contain its findings.',
    );
  });

  it('orders by priority, then by impact', () => {
    const runDir = makeReviewedRun([
      buildFinding({ id: 'RC-F01', strength: 'moderate', impact: { question: 'D', level: 'high' } }),
      buildFinding({ id: 'RC-F02', strength: 'strong', impact: { question: 'D', level: 'medium' } }),
      buildFinding({ id: 'RC-F03', strength: 'strong', impact: { question: 'D', level: 'high' } }),
    ]);
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: ['RC-F01', 'RC-F02', 'RC-F03'].map((finding) => ({
        finding,
        disposition: 'confirmed',
        reason: 'Checked.',
        asRecommended: true,
      })),
    });

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    const order = ['| RC-F03 |', '| RC-F01 |', '| RC-F02 |'].map((row) => report.indexOf(row));
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });
});

// region | Helpers

/**
 * Writes the plan of the file source `app-dump` with the given aggregates, and an answer of the given status to its
 * first aggregate.
 */
function writeAggregates(
  runDir: string,
  status: Answers['answers'][number]['status'],
  aggregates = [buildAggregate()],
): void {
  const dir = path.join(runDir, 'file', 'app-dump');
  writeJsonFile(path.join(dir, 'plan.json'), buildAggregatePlan(aggregates));
  const answer: Answers['answers'][number] = {
    id: 'AC-1-01',
    status,
    window: { from: '2026-01-01', to: '2026-06-30' },
    definitions: 'Distinct users.',
    filters: 'None.',
    figures: status === 'answered' ? [{ name: 'signed-up', value: 12, counts: 'users' }] : [],
    tables: [],
  };
  writeJsonFile(path.join(dir, 'answers.json'), { answers: [answer] });
}

/** Returns the body of a `##` section of a rendered report. */
function readSection(report: string, heading: string): string {
  const start = report.indexOf(`\n## ${heading}\n\n`);
  if (start === -1) throw new Error(`the report does not contain a "${heading}" section`);
  const body = report.slice(start + heading.length + 6);
  const end = body.indexOf('\n## ');
  return (end === -1 ? body : body.slice(0, end)).trim();
}

// endregion | Helpers

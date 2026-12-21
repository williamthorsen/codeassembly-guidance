import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { mergeFindings, writeRefuterInput } from '../merge.ts';
import { writeQueue } from '../queue.ts';
import { renderReport } from '../report.ts';
import { writeJsonFile } from '../run-files.ts';
import type { Finding } from '../schemas.ts';
import {
  buildAnswer,
  buildFinding,
  buildQuestion,
  makeRunDir,
  writeInputs,
  writeRound,
} from '../test-utils/run-fixture.ts';

const BRIEF = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/brief.md');
const TEMPLATE = path.join(
  import.meta.dirname,
  '../../../content/skills/_data/customer-insights/report-templates/default.md',
);
const NOW = new Date('2026-12-18T12:00:00.000Z');

describe(mergeFindings, () => {
  it('joins a named group under its lowest ID and keeps every source ID', () => {
    const runDir = makeAnsweredRun([
      buildFinding({ id: 'RC02' }),
      buildFinding({ id: 'RC01' }),
      buildFinding({ id: 'RC03' }),
    ]);

    const merged = mergeFindings({ runDir, joins: [['RC03', 'RC01']] });

    expect(merged.map((finding) => [finding.id, finding.sources])).toEqual([
      ['RC01', ['RC01', 'RC03']],
      ['RC02', ['RC02']],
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

  it('refuses a join that names an ID that no lens reported', () => {
    const runDir = makeAnsweredRun([buildFinding()]);

    expect(() => mergeFindings({ runDir, joins: [['RC01', 'RC09']] })).toThrow(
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

    expect(writeQueue(runDir)).toEqual({ findings: 2, openFlags: 0, withoutRecommendation: 0 });
    const queue = readFileSync(path.join(runDir, 'queue.md'), 'utf8');
    expect(queue).toContain('### RC01: Monthly plans churn faster than annual plans.');
    expect(queue).toContain('- **Evidence strength**: lens moderate, refuter weak');
  });
});

describe(renderReport, () => {
  it('refuses a finding that the developer has not disposed of', () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        { finding: 'RC01', disposition: 'confirmed', reason: 'Matches the billing export.', asRecommended: true },
      ],
    });

    expect(() => renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW })).toThrow(
      expect.objectContaining({ code: 'undisposed-finding' }),
    );
  });

  it('ranks the confirmed and changed findings, and lists the rejected ones apart', () => {
    const runDir = makeReviewedRun();
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: [
        {
          finding: 'MP01',
          disposition: 'changed',
          strength: 'strong',
          reason: 'Reconciled in round 2.',
          asRecommended: false,
        },
        { finding: 'RC01', disposition: 'rejected', reason: 'The window is one season.', asRecommended: true },
      ],
    });

    const result = renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW });

    expect(result).toMatchObject({ ranked: 1, rejected: 1 });
    const report = readFileSync(result.path, 'utf8');
    const [ranked, appendix] = report.split('### Other findings, as disposed', 2);
    expect(ranked).toContain('| MP01 |');
    expect(ranked).toContain('| strong | medium | 6 |');
    expect(ranked).not.toContain('RC01');
    expect(appendix).toContain(
      'RC01: Monthly plans churn faster than annual plans. Rejected: The window is one season.',
    );
    expect(report).toContain('**Customer**: the paying account.');
  });

  it('lists a file source among the limitations as set aside', () => {
    const runDir = makeReviewedRun();
    writeInputs(runDir, [
      '{ id: app-dump, kind: file, domain: application, name: App database dump, access: ~/dumps/app.pgsql }',
    ]);
    confirmEveryFinding(runDir);

    const report = readFileSync(
      renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path,
      'utf8',
    );

    expect(report).toContain('- App database dump (file, ~/dumps/app.pgsql): this brief version does not read it.');
    expect(report).toContain('**Sources**: Billing agent (billing, relay), App database dump (application, file)');
  });

  it('lists among the limitations each lens entry that the run could not ask a source about', () => {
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

  it('orders by priority, then by impact', () => {
    const runDir = makeReviewedRun([
      buildFinding({ id: 'RC01', strength: 'moderate', impact: { question: 'D', level: 'high' } }),
      buildFinding({ id: 'RC02', strength: 'strong', impact: { question: 'D', level: 'medium' } }),
      buildFinding({ id: 'RC03', strength: 'strong', impact: { question: 'D', level: 'high' } }),
    ]);
    writeJsonFile(path.join(runDir, 'dispositions.json'), {
      reviewer: 'Reviewer',
      dispositions: ['RC01', 'RC02', 'RC03'].map((finding) => ({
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

    const order = ['| RC03 |', '| RC01 |', '| RC02 |'].map((row) => report.indexOf(row));
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });
});

// region | Helpers

/** Writes dispositions that confirm both findings of a reviewed run. */
function confirmEveryFinding(runDir: string): void {
  writeJsonFile(path.join(runDir, 'dispositions.json'), {
    reviewer: 'Reviewer',
    dispositions: ['MP01', 'RC01'].map((finding) => ({
      finding,
      disposition: 'confirmed',
      reason: 'Checked.',
      asRecommended: true,
    })),
  });
}

/** Writes a run with one clean relay round and one lens file containing the given findings. */
function makeAnsweredRun(findings: Finding[]): string {
  const runDir = makeRunDir();
  const question = buildQuestion();
  writeRound({ runDir, questions: [question], answers: [buildAnswer(question)] });
  writeJsonFile(path.join(runDir, 'lenses', 'findings.json'), { lens: 'Retention and churn', findings });
  return runDir;
}

/** Writes a merged, refuted, and recommended run whose default findings are RC01 and MP01. */
function makeReviewedRun(
  findings: Finding[] = [
    buildFinding(),
    buildFinding({ id: 'MP01', lens: 'Monetization and pricing', impact: { question: 'Pricing', level: 'medium' } }),
  ],
): string {
  const runDir = makeAnsweredRun(findings);
  mergeFindings({ runDir, joins: [] });
  writeJsonFile(path.join(runDir, 'refutation.json'), {
    refutations: findings.map((finding) => ({
      finding: finding.id,
      tests: [{ test: 'seasonality', result: 'fails', argument: 'The window is one season.' }],
      verdict: 'disputed',
      strength: 'weak',
      argument: 'Six months cannot separate a trend from the calendar.',
    })),
  });
  writeJsonFile(path.join(runDir, 'recommendations.json'), {
    recommendations: findings.map((finding) => ({
      finding: finding.id,
      disposition: 'confirmed',
      reason: 'Plausible.',
    })),
  });
  writeJsonFile(path.join(runDir, 'report-notes.json'), {
    executiveSummary: 'Annual plans retain better.',
    recommendations: ['Ask for 12 months of data.'],
    openQuestions: [],
  });
  return runDir;
}

// endregion | Helpers

/** Builds a refuted run with a coded support source and a dump source, for second-source results. */
import path from 'node:path';

import type { Aggregate } from '../dump-schemas.ts';
import type { Finding, SecondSource } from '../finding-schemas.ts';
import { mergeFindings } from '../merge.ts';
import { getFileSourceDir, writeJsonFile } from '../run-files.ts';
import type { Answers } from '../schemas.ts';
import { buildAggregate, buildAggregatePlan } from './aggregate-plan.ts';
import { FEATURE_AREAS, SUPPORT_SOURCE } from './prepared-source.ts';
import { buildReportNotes } from './report-notes.ts';
import { buildFinding, UNTESTED_SECOND_SOURCE, writeInputs } from './run-fixture.ts';
import { buildThemeFinding, makeThemedRun } from './themes-fixture.ts';

type Answer = Answers['answers'][number];

export const DUMP_SOURCE_ID = 'app-dump';

const DUMP_SOURCE = `{ id: ${DUMP_SOURCE_ID}, kind: file, domain: application, name: App database, access: dump, format: postgres-plain }`;

/** A second-source result in which the dump's billing aggregate supports a finding of the support source. */
export const SUPPORTING_AGGREGATE = {
  result: 'supports',
  dimension: 'feature-area',
  value: 'billing',
  evidence: [{ source: DUMP_SOURCE_ID, question: 'FA-1-01', figure: 'invoices-corrected' }],
  argument: 'Corrected invoices are the most frequent billing event in the dump.',
} as const satisfies SecondSource;

/** Returns the dump's aggregate in the billing area, which counts the accounts with a corrected invoice. */
export function buildBillingAggregate(overrides: Partial<Aggregate> = {}): Aggregate {
  return buildAggregate({
    id: 'FA-1-01',
    lens: 'Feature adoption',
    entry: 'FA01',
    area: 'billing',
    text: 'How many accounts had an invoice corrected?',
    measures: [{ name: 'invoices-corrected', counts: 'customers' }],
    ...overrides,
  });
}

/** Returns a finding of the feature-adoption lens that cites the dump's billing aggregate. */
export function buildDumpFinding(overrides: Partial<Finding> = {}): Finding {
  return buildFinding({
    id: 'FA-F01',
    lens: 'Feature adoption',
    claim: 'One account in ten had an invoice corrected.',
    metric: {
      name: 'accounts with a corrected invoice',
      counts: 'customers',
      window: { from: '2026-01-01', to: '2026-06-30' },
      value: '14 of 140',
    },
    evidence: [{ source: DUMP_SOURCE_ID, question: 'FA-1-01', figure: 'invoices-corrected' }],
    ...overrides,
  });
}

/** Writes dispositions that confirm each of `findings`, and report notes for them, so that the run can be reported. */
export function confirmFindings(runDir: string, findings: readonly string[]): void {
  writeJsonFile(path.join(runDir, 'dispositions.json'), {
    reviewer: 'Robin',
    excerptReview: { removed: [] },
    dispositions: findings.map((finding) => ({
      finding,
      disposition: 'confirmed',
      reason: 'Checked.',
      asRecommended: true,
    })),
  });
  writeJsonFile(path.join(runDir, 'report-notes.json'), buildReportNotes(findings));
}

/**
 * Creates a merged and refuted run whose inputs list the relay source `billing`, the coded support source `intercom`,
 * and the dump source `app-dump` with one answered aggregate in the billing area. Each finding takes the second-source
 * result that `secondSources` gives for its ID, and is disputed when that result contradicts it. Returns the run
 * directory.
 */
export function makeTwoSourceRun(
  secondSources: Readonly<Record<string, SecondSource>> = {},
  findings: readonly Finding[] = [buildThemeFinding()],
): string {
  const runDir = makeThemedRun(findings);
  writeInputs(runDir, [SUPPORT_SOURCE, DUMP_SOURCE], 'Emails and names', FEATURE_AREAS);
  writeDumpAggregates(runDir);
  mergeFindings({ runDir, joins: [] });
  writeRefutation(runDir, findings, secondSources);
  writeJsonFile(path.join(runDir, 'recommendations.json'), {
    recommendations: findings.map((finding) => ({
      finding: finding.id,
      disposition: 'confirmed',
      reason: 'Plausible.',
    })),
  });
  return runDir;
}

/** Writes the dump's plan and one answer per aggregate, with the value 14 for each measure when it is answered. */
export function writeDumpAggregates(
  runDir: string,
  aggregates: Aggregate[] = [buildBillingAggregate()],
  status: Answer['status'] = 'answered',
): void {
  const dir = getFileSourceDir(runDir, DUMP_SOURCE_ID);
  writeJsonFile(path.join(dir, 'plan.json'), { ...buildAggregatePlan(aggregates), source: DUMP_SOURCE_ID });
  const answers = aggregates.map((aggregate): Answer => ({
    id: aggregate.id,
    status,
    window: { from: '2026-01-01', to: '2026-06-30' },
    definitions: 'Distinct accounts.',
    filters: 'Test accounts excluded.',
    figures:
      status === 'answered'
        ? aggregate.measures.map((measure) => ({ name: measure.name, value: 14, counts: 'customers' }))
        : [],
    tables: [],
  }));
  writeJsonFile(path.join(dir, 'answers.json'), { answers });
}

/** Writes a refutation that gives each finding its second-source result, `cannot-test` when none is given. */
export function writeRefutation(
  runDir: string,
  findings: readonly Finding[],
  secondSources: Readonly<Record<string, SecondSource>> = {},
): void {
  writeJsonFile(path.join(runDir, 'refutation.json'), {
    refutations: findings.map((finding) => {
      const secondSource = secondSources[finding.id] ?? UNTESTED_SECOND_SOURCE;
      return {
        finding: finding.id,
        tests: [{ test: 'source-coverage', result: 'passes', argument: 'The source covers the whole window.' }],
        verdict: secondSource.result === 'contradicts' ? 'disputed' : 'upheld',
        strength: 'moderate',
        argument: 'The count holds.',
        secondSource,
      };
    }),
  });
}

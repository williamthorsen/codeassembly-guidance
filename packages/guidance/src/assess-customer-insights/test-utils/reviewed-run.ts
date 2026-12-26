import path from 'node:path';

import type { Finding } from '../finding-schemas.ts';
import { mergeFindings } from '../merge.ts';
import { writeJsonFile } from '../run-files.ts';
import type { Answers } from '../schemas.ts';
import { buildReportNotes } from './report-notes.ts';
import {
  buildAnswer,
  buildFinding,
  buildQuestion,
  makeRunDir,
  UNTESTED_SECOND_SOURCE,
  writeRound,
} from './run-fixture.ts';

/** Writes dispositions that confirm both findings of a reviewed run. */
export function confirmEveryFinding(runDir: string): void {
  writeJsonFile(path.join(runDir, 'dispositions.json'), {
    reviewer: 'Reviewer',
    dispositions: ['MP-F01', 'RC-F01'].map((finding) => ({
      finding,
      disposition: 'confirmed',
      reason: 'Checked.',
      asRecommended: true,
    })),
  });
}

/**
 * Writes a run with one clean relay round, whose answer contains the given tables, and one lens file containing the
 * given findings and untested entries.
 */
export function makeAnsweredRun(
  findings: Finding[],
  tables: Answers['answers'][number]['tables'] = [],
  untested: Array<{ entry: string; missing: string }> = [],
): string {
  const runDir = makeRunDir();
  const question = buildQuestion();
  writeRound({ runDir, questions: [question], answers: [buildAnswer(question, { tables })] });
  writeJsonFile(path.join(runDir, 'lenses', 'retention-and-churn.json'), {
    lens: 'Retention and churn',
    findings,
    untested,
  });
  return runDir;
}

/** Writes a merged, refuted, and recommended run whose default findings are RC-F01 and MP-F01. */
export function makeReviewedRun(
  findings: Finding[] = [
    buildFinding(),
    buildFinding({ id: 'MP-F01', lens: 'Monetization and pricing', impact: { question: 'Pricing', level: 'medium' } }),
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
      secondSource: UNTESTED_SECOND_SOURCE,
    })),
  });
  writeJsonFile(path.join(runDir, 'recommendations.json'), {
    recommendations: findings.map((finding) => ({
      finding: finding.id,
      disposition: 'confirmed',
      reason: 'Plausible.',
    })),
  });
  writeReportNotes(
    runDir,
    findings.map((finding) => finding.id),
  );
  return runDir;
}

/** Writes report notes that give each of `findings` a caveat and cite the first of them. */
export function writeReportNotes(runDir: string, findings: readonly string[]): void {
  writeJsonFile(path.join(runDir, 'report-notes.json'), buildReportNotes(findings));
}

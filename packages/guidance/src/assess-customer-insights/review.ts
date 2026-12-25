/** Joins each finding with its refutation, its recommendation, and its disposition, for the queue and the report. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import type { z } from 'zod';

import { CommandError } from '../assess-security/command-error.ts';
import { readJsonFile } from './run-files.ts';
import {
  type Dispositions,
  DispositionsSchema,
  FindingsSchema,
  IMPACT_LEVELS,
  type MergedFinding,
  type Recommendations,
  RecommendationsSchema,
  type Refutation,
  RefutationSchema,
  STRENGTHS,
} from './schemas.ts';

type Disposition = Dispositions['dispositions'][number];

type Recommendation = Recommendations['recommendations'][number];

/** One finding with everything that the review knows of it. */
export interface ReviewedFinding {
  finding: MergedFinding;
  refutation: Refutation;
  recommendation: Recommendation | undefined;
  disposition: Disposition | undefined;
}

/** A disposed finding's final evidence strength, impact, and priority. */
export interface RankedFinding extends ReviewedFinding {
  disposition: Disposition;
  claim: string;
  meaning: string;
  strength: MergedFinding['strength'];
  impact: MergedFinding['impact']['level'];
  priority: number;
}

/**
 * Reads the findings with their refutations, refusing a finding that lacks one with `missing-refutation`, and attaches
 * each recommendation and disposition that exists.
 */
export function readReview(runDir: string): ReviewedFinding[] {
  const { findings } = readJsonFile(path.join(runDir, 'findings.json'), FindingsSchema, 'missing-findings');
  const refutations = readJsonFile(
    path.join(runDir, 'refutation.json'),
    RefutationSchema,
    'missing-refutation',
  ).refutations;
  const recommendations = readOptional(
    path.join(runDir, 'recommendations.json'),
    RecommendationsSchema,
  )?.recommendations;
  const dispositions = readOptional(path.join(runDir, 'dispositions.json'), DispositionsSchema)?.dispositions;
  return findings.map((finding) => {
    const refutation = refutations.find((entry) => entry.finding === finding.id);
    if (refutation === undefined) {
      throw new CommandError('missing-refutation', `refutation.json does not refute ${finding.id}`);
    }
    return {
      finding,
      refutation,
      recommendation: recommendations?.find((entry) => entry.finding === finding.id),
      disposition: dispositions?.find((entry) => entry.finding === finding.id),
    };
  });
}

/**
 * Ranks the findings that the developer confirmed or changed, refusing a finding without a disposition with
 * `undisposed-finding`, and a changed disposition that keeps the lens's strength, impact, claim, and meaning with
 * `unchanged-finding`. Priority is strength (strong 3, moderate 2, weak 1) times impact (high 3, medium 2, low 1);
 * a tie goes to the higher impact, then to the lower ID.
 */
export function rankFindings(review: readonly ReviewedFinding[]): {
  ranked: RankedFinding[];
  rejected: RankedFinding[];
} {
  const all = review.map((entry): RankedFinding => {
    const { disposition } = entry;
    if (disposition === undefined) {
      throw new CommandError('undisposed-finding', `the developer has not disposed of ${entry.finding.id}`);
    }
    const strength = disposition.strength ?? entry.finding.strength;
    const impact = disposition.impact ?? entry.finding.impact.level;
    const claim = disposition.claim ?? entry.finding.claim;
    const meaning = disposition.meaning ?? entry.finding.meaning;
    requireChange(entry.finding, disposition, 'disposition');
    return {
      ...entry,
      disposition,
      claim,
      meaning,
      strength,
      impact,
      priority: scoreStrength(strength) * scoreImpact(impact),
    };
  });
  const ranked = all
    .filter((entry) => entry.disposition.disposition !== 'rejected')
    .toSorted(
      (a, b) =>
        b.priority - a.priority ||
        scoreImpact(b.impact) - scoreImpact(a.impact) ||
        a.finding.id.localeCompare(b.finding.id),
    );
  return { ranked, rejected: all.filter((entry) => entry.disposition.disposition === 'rejected') };
}

/**
 * Refuses, with `unchanged-finding`, a changed recommendation or disposition that keeps the lens's strength, impact,
 * claim, and meaning.
 */
export function requireChange(
  finding: MergedFinding,
  change: Recommendation | Disposition,
  kind: 'recommendation' | 'disposition',
): void {
  if (
    change.disposition === 'changed' &&
    (change.strength ?? finding.strength) === finding.strength &&
    (change.impact ?? finding.impact.level) === finding.impact.level &&
    (change.claim ?? finding.claim) === finding.claim &&
    (change.meaning ?? finding.meaning) === finding.meaning
  ) {
    throw new CommandError(
      'unchanged-finding',
      `the changed ${kind} of ${finding.id} keeps the lens's strength, impact, claim, and meaning`,
    );
  }
}

// region | Helpers

/** Reads a file with a schema when it exists. */
function readOptional<Schema extends z.ZodType>(file: string, schema: Schema): z.output<Schema> | undefined {
  return existsSync(file) ? readJsonFile(file, schema, 'missing-file') : undefined;
}

/** Scores a impact: high 3, medium 2, low 1. */
function scoreImpact(impact: (typeof IMPACT_LEVELS)[number]): number {
  return IMPACT_LEVELS.length - IMPACT_LEVELS.indexOf(impact);
}

/** Scores an evidence strength: strong 3, moderate 2, weak 1. */
function scoreStrength(strength: (typeof STRENGTHS)[number]): number {
  return STRENGTHS.length - STRENGTHS.indexOf(strength);
}

// endregion | Helpers

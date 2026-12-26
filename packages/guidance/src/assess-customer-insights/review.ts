/** Joins each finding with its refutation, its recommendation, and its disposition, for the queue and the report. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import type { z } from 'zod';

import { CommandError } from '../assess-security/command-error.ts';
import {
  FindingsSchema,
  isThemeEvidence,
  type MergedFinding,
  type Refutation,
  RefutationSchema,
} from './finding-schemas.ts';
import {
  type Dispositions,
  DispositionsSchema,
  type ExcerptReference,
  keyExcerpt,
  type Recommendations,
  RecommendationsSchema,
} from './recommendation-schemas.ts';
import { readJsonFile } from './run-files.ts';
import { IMPACT_LEVELS, STRENGTHS } from './schemas.ts';
import { checkSecondSources } from './second-source.ts';

type Disposition = Dispositions['dispositions'][number];

type Recommendation = Recommendations['recommendations'][number];

/** An excerpt that a finding quotes, with what the review decided about it. */
export interface QuotedExcerpt extends ExcerptReference {
  text: string;
  removalRecommended: boolean;
  removed: boolean;
}

/**
 * One finding with everything that the review knows of it. `excerptsReviewed` is the run's, not the finding's: It is
 * true once the dispositions record the developer's review of every quoted excerpt.
 */
export interface ReviewedFinding {
  finding: MergedFinding;
  refutation: Refutation;
  recommendation: Recommendation | undefined;
  disposition: Disposition | undefined;
  excerpts: QuotedExcerpt[];
  excerptsReviewed: boolean;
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
 * Reads the findings with their refutations, refusing a finding that lacks one with `missing-refutation` and a
 * second-source result that the run does not support as `checkSecondSources` states, and attaches each recommendation
 * and disposition that exists, and each quoted excerpt with its review. Refuses, with `unknown-excerpt`, a recommended
 * or a recorded removal of an excerpt that its finding does not quote.
 */
export function readReview(runDir: string): ReviewedFinding[] {
  const { findings } = readJsonFile(path.join(runDir, 'findings.json'), FindingsSchema, 'missing-findings');
  const refutations = readJsonFile(
    path.join(runDir, 'refutation.json'),
    RefutationSchema,
    'missing-refutation',
  ).refutations;
  const recommended = readOptional(path.join(runDir, 'recommendations.json'), RecommendationsSchema);
  const disposed = readOptional(path.join(runDir, 'dispositions.json'), DispositionsSchema);
  const recommendations = recommended?.recommendations;
  const dispositions = disposed?.dispositions;
  const quoted = findings.flatMap(listQuotedExcerpts);
  const toRemove = keyRemovals(recommended?.removeExcerpts ?? [], quoted, 'recommendations.json');
  const removed = keyRemovals(disposed?.excerptReview?.removed ?? [], quoted, 'dispositions.json');
  const refuted = findings.map((finding) => {
    const refutation = refutations.find((entry) => entry.finding === finding.id);
    if (refutation === undefined) {
      throw new CommandError('missing-refutation', `refutation.json does not refute ${finding.id}`);
    }
    return { finding, refutation };
  });
  checkSecondSources(runDir, refuted);
  return refuted.map(({ finding, refutation }) => {
    return {
      finding,
      refutation,
      recommendation: recommendations?.find((entry) => entry.finding === finding.id),
      disposition: dispositions?.find((entry) => entry.finding === finding.id),
      excerpts: quoted
        .filter((excerpt) => excerpt.finding === finding.id)
        .map((excerpt) => ({
          ...excerpt,
          removalRecommended: toRemove.has(keyExcerpt(excerpt)),
          removed: removed.has(keyExcerpt(excerpt)),
        })),
      excerptsReviewed: disposed?.excerptReview !== undefined,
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

/** Returns the keys of the excerpts that a file removes, refusing one that its finding does not quote. */
function keyRemovals(
  removals: readonly ExcerptReference[],
  quoted: readonly ExcerptReference[],
  file: string,
): Set<string> {
  const known = new Set(quoted.map(keyExcerpt));
  for (const removal of removals) {
    if (!known.has(keyExcerpt(removal))) {
      throw new CommandError(
        'unknown-excerpt',
        `${file} removes an excerpt of ${removal.conversation} for ${removal.source} ${removal.theme}, which ${removal.finding} does not quote`,
      );
    }
  }
  return new Set(removals.map(keyExcerpt));
}

/** Lists each excerpt that a finding's theme evidence quotes. */
function listQuotedExcerpts(finding: MergedFinding): Array<ExcerptReference & { text: string }> {
  return finding.evidence
    .filter((item) => isThemeEvidence(item))
    .flatMap((item) =>
      item.excerpts.map((excerpt) => ({
        finding: finding.id,
        source: item.source,
        theme: item.theme,
        conversation: excerpt.conversation,
        text: excerpt.text,
      })),
    );
}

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

/** Writes the review queue: every finding with its refutation and recommendation, then the open answer flags. */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { listOpenFlags, type OpenFlag } from './check-answers.ts';
import { describeMetricUnit } from './metric-unit.ts';
import { readReview, requireChange, type ReviewedFinding } from './review.ts';

/**
 * Writes `queue.md` and returns the counts that it contains, refusing a changed recommendation that keeps the lens's
 * strength, impact, claim, and meaning with `unchanged-finding`.
 */
export function writeQueue(runDir: string): { findings: number; openFlags: number; withoutRecommendation: number } {
  const review = readReview(runDir);
  for (const { finding, recommendation } of review) {
    if (recommendation !== undefined) requireChange(finding, recommendation, 'recommendation');
  }
  const openFlags = listOpenFlags(runDir);
  const lines = [
    '# Review queue',
    '',
    'Dispose of each finding: `confirmed`, `rejected`, or `changed` (a new evidence strength, impact, claim, or meaning), with a reason. A new claim needs a new meaning. "As recommended" accepts every recommendation that the reply does not override.',
    '',
    '## Findings',
    '',
    ...review.flatMap(renderFinding),
    '## Open answer flags',
    '',
    ...renderOpenFlags(openFlags),
  ];
  writeFileSync(path.join(runDir, 'queue.md'), `${lines.join('\n').trimEnd()}\n`);
  return {
    findings: review.length,
    openFlags: openFlags.length,
    withoutRecommendation: review.filter((entry) => entry.recommendation === undefined).length,
  };
}

// region | Helpers

/** Renders one finding's queue entry. */
function renderFinding(entry: ReviewedFinding): string[] {
  const { finding, refutation, recommendation } = entry;
  const recommended =
    recommendation === undefined
      ? 'none'
      : [
          recommendation.disposition,
          recommendation.strength === undefined ? '' : `strength ${recommendation.strength}`,
          recommendation.impact === undefined ? '' : `impact ${recommendation.impact}`,
          recommendation.claim === undefined ? '' : `claim "${recommendation.claim}"`,
          recommendation.meaning === undefined ? '' : `meaning "${recommendation.meaning}"`,
        ]
          .filter((part) => part !== '')
          .join(', ') + `: ${recommendation.reason}`;
  return [
    `### ${finding.id}: ${finding.claim}`,
    '',
    `- **Meaning**: ${finding.meaning}`,
    `- **Metric**: ${finding.metric.name} (${describeMetricUnit(finding.metric)}), ${finding.metric.window.from} to ${finding.metric.window.to}: ${finding.metric.value}`,
    `- **Evidence strength**: lens ${finding.strength}, refuter ${refutation.strength}`,
    `- **Impact**: ${finding.impact.level}; **research question**: ${finding.impact.question}`,
    `- **Refutation**: ${refutation.verdict}; ${refutation.argument}`,
    `- **Recommendation**: ${recommended}`,
    `- **Joins**: ${finding.sources.join(', ')}`,
    '',
  ];
}

/** Renders the open flags as one grouped item. */
function renderOpenFlags(flags: readonly OpenFlag[]): string[] {
  if (flags.length === 0) return ['None.'];
  return flags.map((flag) => `- ${flag.source} round ${flag.round}, ${flag.question}: ${flag.kind} (${flag.detail})`);
}

// endregion | Helpers

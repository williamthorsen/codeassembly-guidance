/**
 * Writes the review queue: every finding with its refutation, its second-source result, its recommendation, and the
 * excerpts that it quotes, then the open answer flags.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { listOpenFlags, type OpenFlag } from './check-answers.ts';
import { collapseWhitespace } from './check-codings.ts';
import { isThemeEvidence } from './finding-schemas.ts';
import { describeMetricUnit } from './metric-unit.ts';
import { readReview, requireChange, type ReviewedFinding } from './review.ts';
import { describeSecondSource } from './second-source.ts';
import { describeCitedTheme, resolveThemeEvidence } from './theme-evidence.ts';

/**
 * Writes `queue.md` and returns the counts that it contains, refusing a changed recommendation that keeps the lens's
 * strength, impact, claim, and meaning with `unchanged-finding`, and theme evidence that the theme file no longer
 * supports as `merge` does.
 */
export function writeQueue(runDir: string): {
  findings: number;
  openFlags: number;
  withoutRecommendation: number;
  excerpts: number;
} {
  const review = readReview(runDir);
  for (const { finding, recommendation } of review) {
    if (recommendation !== undefined) requireChange(finding, recommendation, 'recommendation');
  }
  const openFlags = listOpenFlags(runDir);
  const excerpts = review.flatMap((entry) => entry.excerpts).length;
  const lines = [
    '# Review queue',
    '',
    'Dispose of each finding: `confirmed`, `rejected`, or `changed` (a new evidence strength, impact, claim, or meaning), with a reason. A new claim needs a new meaning. "As recommended" accepts every recommendation that the reply does not override.',
    '',
    ...(excerpts === 0 ? [] : [EXCERPT_INSTRUCTIONS, '']),
    '## Findings',
    '',
    ...review.flatMap((entry) => renderFinding(runDir, entry)),
    '## Open answer flags',
    '',
    ...renderOpenFlags(openFlags),
  ];
  writeFileSync(path.join(runDir, 'queue.md'), `${lines.join('\n').trimEnd()}\n`);
  return {
    findings: review.length,
    openFlags: openFlags.length,
    withoutRecommendation: review.filter((entry) => entry.recommendation === undefined).length,
    excerpts,
  };
}

// region | Helpers

const EXCERPT_INSTRUCTIONS =
  "Read every excerpt below for a person's name: The redaction misses names, such as those of a customer's own clients, and a script cannot find them. State in the reply that you read the excerpts, and name each one to remove by its conversation ID. The report does not quote an excerpt before that review.";

/** Renders one finding's queue entry. */
function renderFinding(runDir: string, entry: ReviewedFinding): string[] {
  const { finding, refutation, recommendation, excerpts } = entry;
  const themes = finding.evidence
    .filter((item) => isThemeEvidence(item))
    .map((item) => `- **Theme**: ${describeCitedTheme(resolveThemeEvidence(runDir, finding.id, item))}`);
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
    ...themes,
    ...(excerpts.length === 0 ? [] : ['- **Excerpts**:']),
    ...excerpts.map(
      (excerpt) =>
        `  - ${excerpt.source} ${excerpt.theme} ${excerpt.conversation}: "${collapseWhitespace(excerpt.text)}"${excerpt.removalRecommended ? ' (recommended for removal)' : ''}`,
    ),
    `- **Evidence strength**: lens ${finding.strength}, refuter ${refutation.strength}`,
    `- **Impact**: ${finding.impact.level}; **research question**: ${finding.impact.question}`,
    `- **Refutation**: ${refutation.verdict}; ${refutation.argument}`,
    `- **Second source**: ${describeSecondSource(runDir, finding.id, refutation.secondSource)}`,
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

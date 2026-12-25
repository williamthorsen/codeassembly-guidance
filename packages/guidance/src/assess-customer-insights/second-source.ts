/** Checks the refuter's second-source results against the run, and describes them. */
import { CommandError } from '../assess-security/command-error.ts';
import { describeAnswerEvidence, findAbsentPart, keyAnswer, readAnswered } from './answer-evidence.ts';
import { readInputs } from './run-files.ts';
import type { MergedFinding, Refutation, SecondSource, SecondSourceEvidence, ThemeReference } from './schemas.ts';
import { describeCitedTheme, resolveThemeReference } from './theme-evidence.ts';

/**
 * Refuses the first second-source result that the run does not support. A result that supports or contradicts a
 * finding cites only sources that the finding's own evidence does not cite (`same-source`), and only answered
 * questions and aggregates (`unanswered-evidence`), figures and tables that their answers contain
 * (`unknown-evidence`), and themes that their theme files contain (`missing-themes`, `unknown-theme`); a `feature-area`
 * dimension names a feature area of `inputs.md` (`unknown-area`). A refusal names the finding and the item, never a
 * value of an answer.
 */
export function checkSecondSources(
  runDir: string,
  refuted: ReadonlyArray<{ finding: MergedFinding; refutation: Refutation }>,
): void {
  const compared = refuted
    .filter(({ refutation }) => refutation.secondSource.result !== 'cannot-test')
    .toSorted((a, b) => a.finding.id.localeCompare(b.finding.id));
  if (compared.length === 0) return;
  const answered = readAnswered(runDir);
  const areas = new Set(readInputs(runDir).featureAreas.map((area) => area.id));
  for (const { finding, refutation } of compared) {
    const { secondSource } = refutation;
    if (secondSource.result === 'cannot-test') continue;
    const cited = new Set(finding.evidence.map((item) => item.source));
    for (const item of secondSource.evidence) {
      if (cited.has(item.source)) {
        throw new CommandError(
          'same-source',
          `the second-source result of ${finding.id} cites ${item.source}, which the finding itself cites`,
        );
      }
      if (isThemeReference(item)) {
        resolveThemeReference(runDir, `the second-source result of ${finding.id}`, item);
        continue;
      }
      const answer = answered.get(keyAnswer(item.source, item.question));
      if (answer === undefined) {
        throw new CommandError(
          'unanswered-evidence',
          `the second-source result of ${finding.id} cites ${item.source} ${item.question}, which has no answer`,
        );
      }
      const absent = findAbsentPart(item, answer);
      if (absent !== null) {
        throw new CommandError(
          'unknown-evidence',
          `the second-source result of ${finding.id} cites ${absent} of ${item.source} ${item.question}, which the answer does not contain`,
        );
      }
    }
    if (secondSource.dimension === 'feature-area' && !areas.has(secondSource.value)) {
      throw new CommandError(
        'unknown-area',
        `the second-source result of ${finding.id} names the area ${secondSource.value}, which is not a feature area of inputs.md`,
      );
    }
  }
}

/** Counts the second-source results of each kind. */
export function countSecondSources(refutations: readonly Refutation[]): {
  supports: number;
  contradicts: number;
  cannotTest: number;
} {
  const results = refutations.map((refutation) => refutation.secondSource.result);
  return {
    supports: results.filter((result) => result === 'supports').length,
    contradicts: results.filter((result) => result === 'contradicts').length,
    cannotTest: results.filter((result) => result === 'cannot-test').length,
  };
}

/**
 * Describes a second-source result on one line: its result, the dimension and the value of the comparison, what it
 * cites of the second source, and its argument. A cited theme shows its count against the customer conversations.
 */
export function describeSecondSource(runDir: string, findingId: string, secondSource: SecondSource): string {
  if (secondSource.result === 'cannot-test') return `cannot-test. ${secondSource.argument}`;
  const evidence = secondSource.evidence.map((item) =>
    isThemeReference(item)
      ? describeCitedTheme(resolveThemeReference(runDir, findingId, item))
      : describeAnswerEvidence(item),
  );
  return `${secondSource.result}, by ${secondSource.dimension} ${secondSource.value}: ${evidence.join('; ')}. ${secondSource.argument}`;
}

// region | Helpers

/** Returns whether a second-source evidence item cites a theme rather than a part of an answer. */
function isThemeReference(item: SecondSourceEvidence): item is ThemeReference {
  return 'theme' in item;
}

// endregion | Helpers

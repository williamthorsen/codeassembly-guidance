/**
 * Checks the refuter's second-source results against the run, describes them, and lists what a comparison of a finding
 * with the sources that it does not cite can read.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { describeAnswerEvidence, findAbsentPart, keyAnswer, readAnswered } from './answer-evidence.ts';
import { AggregatePlanSchema } from './dump-schemas.ts';
import {
  type Evidence,
  isThemeEvidence,
  type MergedFinding,
  type Refutation,
  type SecondSource,
  type SecondSourceEvidence,
  type ThemeReference,
} from './finding-schemas.ts';
import type { NamedText } from './personal-data-texts.ts';
import { getFileSourceDir, readInputs, readJsonFile } from './run-files.ts';
import type { Inputs } from './schemas.ts';
import { describeCitedTheme, listThemeSources, readThemes, resolveThemeReference } from './theme-evidence.ts';

/** What a comparison of one finding with the sources that it does not cite can read. */
export interface ComparisonCandidates {
  otherSources: Array<Pick<Inputs['sources'][number], 'id' | 'domain' | 'kind'>>;
  areas: string[];
  candidates: Array<{
    source: string;
    aggregates: Array<{ question: string; area: string }>;
    themes: Array<{ theme: string; area: string }>;
  }>;
}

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

/**
 * Lists the sources of the run that a finding does not cite, the feature areas of what it cites, and, per other file
 * source, the answered aggregates and the themes in those areas. A relay question does not name an area, so a relay
 * source is listed without candidates.
 */
export function listComparisonCandidates(runDir: string, inputs: Inputs, finding: MergedFinding): ComparisonCandidates {
  const cited = new Set(finding.evidence.map((item) => item.source));
  const otherSources = inputs.sources
    .filter((source) => !cited.has(source.id))
    .map(({ id, domain, kind }) => ({ id, domain, kind }));
  const areas = [...new Set(finding.evidence.flatMap((item) => findArea(runDir, item) ?? []))].toSorted();
  const answered = readAnswered(runDir);
  const themeSources = new Set(listThemeSources(runDir));
  const candidates = otherSources
    .filter((source) => source.kind === 'file')
    .map((source) => ({
      source: source.id,
      aggregates: readAggregateAreas(runDir, source.id)
        .filter(({ question, area }) => areas.includes(area) && answered.has(keyAnswer(source.id, question)))
        .toSorted((a, b) => a.question.localeCompare(b.question)),
      themes: themeSources.has(source.id)
        ? readThemes(runDir, source.id).themes.flatMap((theme) =>
            theme.area !== null && areas.includes(theme.area) ? { theme: theme.id, area: theme.area } : [],
          )
        : [],
    }))
    .filter((candidate) => candidate.aggregates.length > 0 || candidate.themes.length > 0);
  return { otherSources, areas, candidates };
}

/** Lists the texts of a second-source result that an agent wrote, for the personal-data check. */
export function listSecondSourceTexts(findingId: string, secondSource: SecondSource): NamedText[] {
  return [
    { where: `${findingId} second-source argument`, text: secondSource.argument },
    ...(secondSource.result === 'cannot-test'
      ? []
      : [{ where: `${findingId} second-source value`, text: secondSource.value }]),
  ];
}

// region | Helpers

/** Returns the feature area of a cited theme or a cited aggregate, or null for an item without one. */
function findArea(runDir: string, item: Evidence): string | null {
  if (isThemeEvidence(item)) {
    return readThemes(runDir, item.source).themes.find((theme) => theme.id === item.theme)?.area ?? null;
  }
  return readAggregateAreas(runDir, item.source).find(({ question }) => question === item.question)?.area ?? null;
}

/** Returns whether a second-source evidence item cites a theme rather than a part of an answer. */
function isThemeReference(item: SecondSourceEvidence): item is ThemeReference {
  return 'theme' in item;
}

/** Reads the aggregates of a file source's plan that name a feature area; a source without a plan has none. */
function readAggregateAreas(runDir: string, source: string): Array<{ question: string; area: string }> {
  const file = path.join(getFileSourceDir(runDir, source), 'plan.json');
  if (!existsSync(file)) return [];
  return readJsonFile(file, AggregatePlanSchema, 'missing-plan').aggregates.flatMap((aggregate) =>
    aggregate.area === null ? [] : { question: aggregate.id, area: aggregate.area },
  );
}

// endregion | Helpers

/** The client report's wording of a finding's second-source result: the article's phrase and the appendix's terms. */
import type { COMPARISON_DIMENSIONS, SECOND_SOURCE_RESULTS, SecondSource } from './finding-schemas.ts';
import type { Inputs } from './schemas.ts';

/**
 * What the client report prints for a finding's second-source result: the verb of a comparison with the sources that
 * the result cites, the name of each dimension, and the appendix's term and definition for each result. An article
 * prints the term of a result that could not be tested.
 */
export const CLIENT_SECOND_SOURCE: {
  verb: Readonly<Record<Exclude<(typeof SECOND_SOURCE_RESULTS)[number], 'cannot-test'>, string>>;
  dimension: Readonly<Record<(typeof COMPARISON_DIMENSIONS)[number], string>>;
  definitions: Readonly<Record<(typeof SECOND_SOURCE_RESULTS)[number], { phrase: string; definition: string }>>;
} = {
  verb: { supports: 'Agrees with', contradicts: 'Disagrees with' },
  dimension: { 'feature-area': 'feature area', period: 'period', plan: 'plan' },
  definitions: {
    supports: {
      phrase: 'Agrees with a source',
      definition:
        'Another data source of the study shows the same direction or order for the same feature area, period, or plan, counted in its own unit.',
    },
    contradicts: {
      phrase: 'Disagrees with a source',
      definition:
        'Another data source of the study shows the opposite direction or order for the same feature area, period, or plan.',
    },
    'cannot-test': {
      phrase: 'Not tested against a second source',
      definition:
        'The other data sources of the study do not record the subject of the finding in a form that can be compared. The evidence rating of the finding is unaffected.',
    },
  },
};

/**
 * States a second-source result for the client: whether the cited sources agree, by their names in `inputs.md`, once
 * each and in the order of their first citation, and the dimension of the comparison.
 */
export function describeSecondSourceForClient(secondSource: SecondSource, inputs: Inputs): string {
  if (secondSource.result === 'cannot-test') return CLIENT_SECOND_SOURCE.definitions['cannot-test'].phrase;
  const names = [...new Set(secondSource.evidence.map((item) => item.source))].map(
    (id) => inputs.sources.find((source) => source.id === id)?.name ?? id,
  );
  const { verb, dimension } = CLIENT_SECOND_SOURCE;
  return `${verb[secondSource.result]} ${names.join(', ')}, by ${dimension[secondSource.dimension]}`;
}

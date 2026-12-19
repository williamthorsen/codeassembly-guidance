import type { Report, ScenarioResult } from './report.ts';

/** A scenario's pass count over its trials in one report. */
export interface Rate {
  passed: number;
  trials: number;
}

/** What changed between two reports of one scenario set. */
export interface Comparison {
  /** Each scenario whose pass rate fell, with both rates. */
  falls: Array<{ name: string; before: Rate; after: Rate }>;
  added: string[];
  removed: string[];
  /** The models of each report, when they differ and the comparison was forced. */
  modelMismatch?: { before: string[]; after: string[] } | undefined;
}

/** Reports a comparison that the reports' contents rule out without `--force`. */
export class ComparisonRefused extends Error {
  override name = 'ComparisonRefused';
}

/**
 * Compares two reports: each scenario whose rate fell by any amount, and each scenario in only one report. Refuses
 * reports of different sets, and reports whose models differ unless `force` is set, because a model change moves
 * every rate.
 */
export function compareReports(before: Report, after: Report, options: { force: boolean }): Comparison {
  if (before.set !== after.set) {
    throw new ComparisonRefused(`the reports cover different scenario sets: ${before.set} and ${after.set}`);
  }
  const modelsDiffer = before.models.toSorted().join(',') !== after.models.toSorted().join(',');
  if (modelsDiffer && !options.force) {
    throw new ComparisonRefused(
      `the reports name different models (${formatModels(before.models)} and ${formatModels(after.models)}); pass --force to compare them`,
    );
  }

  const beforeByName = new Map(before.scenarios.map((scenario) => [scenario.name, scenario]));
  const afterByName = new Map(after.scenarios.map((scenario) => [scenario.name, scenario]));
  const falls: Comparison['falls'] = [];
  for (const scenario of after.scenarios) {
    const previous = beforeByName.get(scenario.name);
    if (previous !== undefined && rateOf(scenario) < rateOf(previous)) {
      falls.push({ name: scenario.name, before: toRate(previous), after: toRate(scenario) });
    }
  }
  return {
    falls,
    added: after.scenarios.filter((scenario) => !beforeByName.has(scenario.name)).map((scenario) => scenario.name),
    removed: before.scenarios.filter((scenario) => !afterByName.has(scenario.name)).map((scenario) => scenario.name),
    modelMismatch: modelsDiffer ? { before: before.models, after: after.models } : undefined,
  };
}

/** Renders a comparison as one line per change, ending with a summary line. */
export function renderComparisonText(comparison: Comparison, before: Report, after: Report): string {
  const lines = [
    ...comparison.falls.map(
      ({ name, before: was, after: now }) =>
        `${after.set}/${name}: fell from ${was.passed}/${was.trials} to ${now.passed}/${now.trials}`,
    ),
    ...comparison.added.map((name) => `${after.set}/${name}: only in ${after.ref}`),
    ...comparison.removed.map((name) => `${after.set}/${name}: only in ${before.ref}`),
  ];
  if (comparison.modelMismatch !== undefined) {
    lines.push(
      `models differ: ${formatModels(comparison.modelMismatch.before)} and ${formatModels(comparison.modelMismatch.after)}`,
    );
  }
  const verdict =
    comparison.falls.length === 0
      ? `no scenario fell from ${before.ref} to ${after.ref}`
      : `${comparison.falls.length} scenario${comparison.falls.length === 1 ? '' : 's'} fell from ${before.ref} to ${after.ref}`;
  lines.push(`${after.set}: ${verdict}`);
  return `${lines.join('\n')}\n`;
}

// region | Helpers

/** Renders a report's models for a message. */
function formatModels(models: ReadonlyArray<string>): string {
  return models.length === 0 ? 'none reported' : models.join(', ');
}

/** Returns a scenario's pass fraction. */
function rateOf(scenario: ScenarioResult): number {
  return scenario.passed / scenario.trials;
}

/** Returns a scenario's pass count over its trials. */
function toRate(scenario: ScenarioResult): Rate {
  return { passed: scenario.passed, trials: scenario.trials };
}

// endregion | Helpers

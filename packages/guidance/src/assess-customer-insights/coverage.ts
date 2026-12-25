/**
 * Routes each lens entry to the sources whose domain can answer it, and checks a question plan against that routing and
 * against the figures that its relations name.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { CommandError } from '../assess-security/command-error.ts';
import { isRecord } from '../lib/type-guards.ts';
import {
  getRoundDir,
  getSourceFormat,
  listRounds,
  readInputs,
  readJsonFile,
  requireRelaySource,
  writeJsonFile,
} from './run-files.ts';
import {
  type Coverage,
  CoverageSchema,
  type Inputs,
  type QuestionPlan,
  QuestionPlanSchema,
  SOURCE_DOMAINS,
  SOURCE_QUESTION_PREFIX,
  type SourceDomain,
} from './schemas.ts';

export type CoverageEntry = Coverage['entries'][number];

/** A question that a plan asks of a source to which the routing does not send it. */
export interface MisroutedQuestion {
  question: string;
  entry: string;
  reason: string;
}

/** A figure reference of a reconciliation relation that does not name any expected figure. */
export interface UnresolvedReference {
  relation: string;
  reference: string;
}

/**
 * Returns each entry of the run's lenses with the relay sources that a plan asks about it, the file sources that the
 * run reads for it, and the file sources set aside because the helper cannot read their format, by the domains that
 * the entry declares. `briefPath` locates the lens files, which the inputs name relative to the brief.
 */
export function buildCoverage(inputs: Inputs, briefPath: string): CoverageEntry[] {
  return inputs.lenses.flatMap((lens) => {
    const lensPath = path.resolve(path.dirname(briefPath), lens);
    if (!existsSync(lensPath)) throw new CommandError('invalid-input', `the lens ${lensPath} does not exist`);
    return parseLens(readFileSync(lensPath, 'utf8'), lensPath).map((entry) => ({
      ...entry,
      ...routeEntry(entry.domains, inputs.sources),
    }));
  });
}

/**
 * Checks one round's question plan against `coverage.json`: A question that names a lens entry is misrouted when the
 * lenses do not contain the entry, when its ID does not start with the entry's prefix, or when the routing does not
 * send the entry to the plan's source. A reference of a relation is unresolved when it does not name an expected figure
 * of a question in this plan or in a plan of an earlier round of the source, because `check-answers` never checks such
 * a relation. A follow-up that addresses a `totals-do-not-reconcile` flag is unreconciled when no relation of the plan
 * references one of its expected figures, because only a relation shows that the new figures add up. A question of a
 * round after the first is new when it names an entry and does not follow a flagged question. Reports also whether the
 * plan asks the source what it records.
 */
export function checkPlan(input: { runDir: string; source: string; round: number }): {
  misrouted: MisroutedQuestion[];
  unresolved: UnresolvedReference[];
  unreconciled: string[];
  newQuestions: Array<{ question: string; entry: string }>;
  asksSource: boolean;
} {
  requireRelaySource(input.runDir, input.source);
  const coverage = readJsonFile(path.join(input.runDir, 'coverage.json'), CoverageSchema, 'missing-coverage');
  const planPath = path.join(getRoundDir(input.runDir, input.source, input.round), 'plan.json');
  const plan = readJsonFile(planPath, QuestionPlanSchema, 'missing-plan');
  const entries = new Map(coverage.entries.map((entry) => [entry.id, entry]));
  const misrouted: MisroutedQuestion[] = [];
  for (const question of plan.questions) {
    if (question.entry === null) continue;
    const reason = findMisrouting({
      id: question.id,
      entry: entries.get(question.entry),
      source: input.source,
      routed: (entry) => entry.relay,
    });
    if (reason !== null) misrouted.push({ question: question.id, entry: question.entry, reason });
  }
  const asksSource = plan.questions.some((question) => isSourceQuestion(question.id));
  const expected = listExpectedFigures(input.runDir, input.source, input.round, plan);
  const unresolved = plan.reconcile.flatMap((relation) =>
    [relation.total, ...relation.parts]
      .filter((reference) => !expected.has(reference))
      .map((reference) => ({ relation: relation.id, reference })),
  );
  const related = new Set(
    plan.reconcile
      .flatMap((relation) => [relation.total, ...relation.parts])
      .map((reference) => reference.split('.', 1)[0]),
  );
  const unreconciled = plan.questions
    .filter((question) => question.addresses === 'totals-do-not-reconcile' && !related.has(question.id))
    .map((question) => question.id);
  const newQuestions =
    plan.round === 1
      ? []
      : plan.questions.flatMap((question) =>
          question.entry !== null && question.follows === null
            ? [{ question: question.id, entry: question.entry }]
            : [],
        );
  return { misrouted, unresolved, unreconciled, newQuestions, asksSource };
}

/**
 * Returns why the routing does not send the entry of a question or an aggregate to a source, or null when it does.
 * `routed` selects the entry's sources of the plan's kind: its relay sources or its file sources.
 */
export function findMisrouting(input: {
  id: string;
  entry: CoverageEntry | undefined;
  source: string;
  routed: (entry: CoverageEntry) => readonly string[];
}): string | null {
  const { entry } = input;
  if (entry === undefined) return "the run's lenses do not contain the entry";
  const prefix = /^[A-Z]+/.exec(entry.id)?.[0] ?? '';
  if (!input.id.startsWith(`${prefix}-`)) return `the question's ID does not start with the entry's prefix ${prefix}`;
  if (!input.routed(entry).includes(input.source)) {
    return `the entry's domains (${entry.domains.join(', ')}) do not include the domain of ${input.source}`;
  }
  return null;
}

/** Returns whether a question asks a relay source what it records, by its ID's prefix. */
export function isSourceQuestion(questionId: string): boolean {
  return questionId.startsWith(`${SOURCE_QUESTION_PREFIX}-`);
}

/** Returns the entries that the run neither asks a relay source about nor reads a file source for. */
export function listUncovered(entries: readonly CoverageEntry[]): CoverageEntry[] {
  return entries.filter((entry) => entry.relay.length === 0 && entry.file.length === 0);
}

/**
 * Writes `coverage.json` and `coverage.md` into the run directory, and returns the routing's counts: `setAside` counts
 * the uncovered entries that only a set-aside source could answer, and `uncovered` the rest.
 */
export function writeCoverage(input: { runDir: string; briefPath: string }): {
  path: string;
  entries: number;
  covered: number;
  setAside: number;
  uncovered: number;
} {
  const inputs = readInputs(input.runDir);
  const entries = buildCoverage(inputs, input.briefPath);
  writeJsonFile(path.join(input.runDir, 'coverage.json'), { entries });
  const coveragePath = path.join(input.runDir, 'coverage.md');
  writeFileSync(coveragePath, renderCoverage(entries));
  const uncovered = listUncovered(entries);
  return {
    path: coveragePath,
    entries: entries.length,
    covered: entries.length - uncovered.length,
    setAside: uncovered.filter((entry) => entry.setAside.length > 0).length,
    uncovered: uncovered.filter((entry) => entry.setAside.length === 0).length,
  };
}

// region | Helpers

/** Returns the reference of each figure that a plan of the source expects, up to and including a round. */
function listExpectedFigures(runDir: string, source: string, round: number, plan: QuestionPlan): Set<string> {
  const earlier = listRounds(runDir, source)
    .filter((candidate) => candidate < round)
    .map((candidate) => path.join(getRoundDir(runDir, source, candidate), 'plan.json'))
    .filter((file) => existsSync(file))
    .map((file) => readJsonFile(file, QuestionPlanSchema, 'missing-plan'));
  return new Set(
    [...earlier, plan].flatMap((each) =>
      each.questions.flatMap((question) => question.expected.map((figure) => `${question.id}.${figure.name}`)),
    ),
  );
}

/** Parses a lens file's entries, each with its ID, its name, and the domains that it declares. */
function parseLens(
  content: string,
  lensPath: string,
): Array<{ id: string; lens: string; name: string; domains: SourceDomain[] }> {
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1];
  const parsed: unknown = frontmatter === undefined ? undefined : parseYaml(frontmatter);
  const label = isRecord(parsed) ? parsed['label'] : undefined;
  if (typeof label !== 'string' || label.trim() === '') {
    throw new CommandError('invalid-input', `${lensPath} does not declare a label`);
  }
  return content
    .split(/^(?=## )/m)
    .filter((section) => section.startsWith('## '))
    .map((section) => {
      const heading = /^## ([A-Z]{2,}\d{2}): (.+)$/m.exec(section);
      const id = heading?.[1];
      const name = heading?.[2];
      if (id === undefined || name === undefined) {
        throw new CommandError('invalid-input', `${lensPath} contains a heading that is not an entry heading`);
      }
      const declared = /^\*\*Domains:\*\* (.+)$/m.exec(section)?.[1];
      if (declared === undefined) {
        throw new CommandError('invalid-input', `${lensPath}: the entry ${id} does not declare its domains`);
      }
      const domains = declared.split(',').map((domain) => parseDomain(domain.trim(), lensPath, id));
      return { id, lens: label, name: name.trim(), domains };
    });
}

/** Parses one declared domain, refusing a name that is not a source domain. */
function parseDomain(value: string, lensPath: string, entryId: string): SourceDomain {
  const domain = SOURCE_DOMAINS.find((candidate) => candidate === value);
  if (domain === undefined) {
    throw new CommandError('invalid-input', `${lensPath}: the entry ${entryId} declares the unknown domain "${value}"`);
  }
  return domain;
}

/** Renders the routing as a table, then the entries that the run does not cover. */
function renderCoverage(entries: readonly CoverageEntry[]): string {
  const rows = entries.map(
    (entry) =>
      `| ${entry.id} | ${entry.lens}: ${entry.name} | ${entry.domains.join(', ')} | ${renderSources(entry.relay)} | ${renderSources(entry.file)} | ${renderSources(entry.setAside)} |`,
  );
  const uncovered = listUncovered(entries).map(
    (entry) =>
      `- ${entry.id} (${entry.name}): ${
        entry.setAside.length > 0
          ? `only ${entry.setAside.join(', ')} could answer it, and the helper cannot read its format`
          : `the run does not have a source in the domain ${entry.domains.join(' or ')}`
      }`,
  );
  return [
    '# Coverage',
    '',
    'Each lens entry, the domains that can answer it, the relay sources that a plan asks about it, the file sources that the run reads for it, and the file sources set aside because the helper cannot read their format.',
    '',
    '| Entry | Name | Domains | Asked of | Read from | Set aside |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## Entries that the run does not cover',
    '',
    ...(uncovered.length === 0 ? ['None.'] : uncovered),
    '',
  ].join('\n');
}

/** Renders a list of source IDs for a table cell. */
function renderSources(sources: readonly string[]): string {
  return sources.length === 0 ? 'none' : sources.join(', ');
}

/**
 * Splits the sources whose domain an entry declares into relay sources, file sources that the helper can read, and file
 * sources whose format it cannot read.
 */
function routeEntry(
  domains: readonly SourceDomain[],
  sources: Inputs['sources'],
): { relay: string[]; file: string[]; setAside: string[] } {
  const matching = sources.filter((source) => domains.includes(source.domain));
  const files = matching.filter((source) => source.kind === 'file');
  return {
    relay: matching.filter((source) => source.kind === 'relay').map((source) => source.id),
    file: files.filter((source) => getSourceFormat(source) !== 'other').map((source) => source.id),
    setAside: files.filter((source) => getSourceFormat(source) === 'other').map((source) => source.id),
  };
}

// endregion | Helpers

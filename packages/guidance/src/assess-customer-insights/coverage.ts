/** Routes each lens entry to the sources whose domain can answer it, and checks a question plan against that routing. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { CommandError } from '../assess-security/command-error.ts';
import { isRecord } from '../lib/type-guards.ts';
import { getRoundDir, readInputs, readJsonFile, requireRelaySource, writeJsonFile } from './run-files.ts';
import {
  type Coverage,
  CoverageSchema,
  type Inputs,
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

/**
 * Returns each entry of the run's lenses with the relay sources that a plan asks about it and the file sources that
 * could answer it, by the domains that the entry declares. `briefPath` locates the lens files, which the inputs name
 * relative to the brief.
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
 * send the entry to the plan's source. Reports also whether the plan asks the source what it records.
 */
export function checkPlan(input: { runDir: string; source: string; round: number }): {
  misrouted: MisroutedQuestion[];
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
    const reason = findMisrouting(question.id, entries.get(question.entry), input.source);
    if (reason !== null) misrouted.push({ question: question.id, entry: question.entry, reason });
  }
  const asksSource = plan.questions.some((question) => isSourceQuestion(question.id));
  return { misrouted, asksSource };
}

/** Returns whether a question asks a relay source what it records, by its ID's prefix. */
export function isSourceQuestion(questionId: string): boolean {
  return questionId.startsWith(`${SOURCE_QUESTION_PREFIX}-`);
}

/** Returns the entries that a plan does not ask any relay source about. */
export function listUnasked(entries: readonly CoverageEntry[]): CoverageEntry[] {
  return entries.filter((entry) => entry.relay.length === 0);
}

/** Writes `coverage.json` and `coverage.md` into the run directory, and returns the routing's counts. */
export function writeCoverage(input: { runDir: string; briefPath: string }): {
  path: string;
  entries: number;
  asked: number;
  setAside: number;
  uncovered: number;
} {
  const inputs = readInputs(input.runDir);
  const entries = buildCoverage(inputs, input.briefPath);
  writeJsonFile(path.join(input.runDir, 'coverage.json'), { entries });
  const coveragePath = path.join(input.runDir, 'coverage.md');
  writeFileSync(coveragePath, renderCoverage(entries));
  const unasked = listUnasked(entries);
  return {
    path: coveragePath,
    entries: entries.length,
    asked: entries.length - unasked.length,
    setAside: unasked.filter((entry) => entry.file.length > 0).length,
    uncovered: unasked.filter((entry) => entry.file.length === 0).length,
  };
}

// region | Helpers

/** Returns why the routing does not send a question's entry to a source, or null when it does. */
function findMisrouting(questionId: string, entry: CoverageEntry | undefined, source: string): string | null {
  if (entry === undefined) return "the run's lenses do not contain the entry";
  const prefix = /^[A-Z]+/.exec(entry.id)?.[0] ?? '';
  if (!questionId.startsWith(`${prefix}-`)) return `the question's ID does not start with the entry's prefix ${prefix}`;
  if (!entry.relay.includes(source)) {
    return `the entry's domains (${entry.domains.join(', ')}) do not include the domain of ${source}`;
  }
  return null;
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

/** Renders the routing as a table, then the entries that a plan does not ask any relay source about. */
function renderCoverage(entries: readonly CoverageEntry[]): string {
  const rows = entries.map(
    (entry) =>
      `| ${entry.id} | ${entry.lens}: ${entry.name} | ${entry.domains.join(', ')} | ${renderSources(entry.relay)} | ${renderSources(entry.file)} |`,
  );
  const unasked = listUnasked(entries).map(
    (entry) =>
      `- ${entry.id} (${entry.name}): ${
        entry.file.length > 0
          ? `only ${entry.file.join(', ')} could answer it, and this brief version does not read a file source`
          : `the run does not have a source in the domain ${entry.domains.join(' or ')}`
      }`,
  );
  return [
    '# Coverage',
    '',
    'Each lens entry, the domains that can answer it, the relay sources that a plan asks about it, and the file sources that could answer it.',
    '',
    '| Entry | Name | Domains | Asked of | Set aside |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## Entries that a plan does not ask about',
    '',
    ...(unasked.length === 0 ? ['None.'] : unasked),
    '',
  ].join('\n');
}

/** Renders a list of source IDs for a table cell. */
function renderSources(sources: readonly string[]): string {
  return sources.length === 0 ? 'none' : sources.join(', ');
}

/** Splits the sources whose domain an entry declares into relay sources and file sources. */
function routeEntry(domains: readonly SourceDomain[], sources: Inputs['sources']): { relay: string[]; file: string[] } {
  const matching = sources.filter((source) => domains.includes(source.domain));
  return {
    relay: matching.filter((source) => source.kind === 'relay').map((source) => source.id),
    file: matching.filter((source) => source.kind === 'file').map((source) => source.id),
  };
}

// endregion | Helpers

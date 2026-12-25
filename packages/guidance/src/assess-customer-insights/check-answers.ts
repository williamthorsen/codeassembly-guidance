/** Flags each answer of a relay round whose definitions, filters, window, units, or totals the run cannot trust. */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from '../assess-security/command-error.ts';
import { isSourceQuestion } from './coverage.ts';
import { isIngested } from './ingest.ts';
import { getRoundDir, listRounds, listSources, readJsonFile, requireRelaySource, writeJsonFile } from './run-files.ts';
import {
  type Answers,
  AnswersSchema,
  type Flag,
  FlagsSchema,
  type QuestionPlan,
  QuestionPlanSchema,
} from './schemas.ts';

/** A flag that no follow-up has closed, with the source and the round that raised it. */
export interface OpenFlag extends Flag {
  source: string;
  round: number;
}

type Answer = Answers['answers'][number];

/**
 * The flags and the follow-up links of a source's checked rounds. `flagged` lists each flagged question's flag kinds,
 * and `followers` lists the follow-ups of each flag, by `flagKey`.
 */
interface FollowUpGraph {
  flagged: ReadonlyMap<string, ReadonlySet<Flag['kind']>>;
  followers: ReadonlyMap<string, readonly string[]>;
  checked: ReadonlySet<string>;
}

type Question = QuestionPlan['questions'][number];

/**
 * Checks one round's transcribed answers against its plan, writes the round's `flags.json`, then closes each flag of
 * any round whose question a resolved follow-up now answers. Returns this round's flags and every open flag of the
 * source.
 */
export function checkAnswers(input: { runDir: string; source: string; round: number }): {
  flags: Flag[];
  open: OpenFlag[];
} {
  requireRelaySource(input.runDir, input.source);
  const roundDir = getRoundDir(input.runDir, input.source, input.round);
  if (!isIngested(roundDir)) {
    throw new CommandError('not-ingested', `run ingest for ${input.source} round ${input.round} first`);
  }
  const plan = readPlan(roundDir);
  if (plan.source !== input.source || plan.round !== input.round) {
    throw new CommandError('invalid-input', `${roundDir}/plan.json names ${plan.source} round ${plan.round}`);
  }
  const answers = readJsonFile(path.join(roundDir, 'answers.json'), AnswersSchema, 'missing-transcription');
  const byId = indexAnswers(plan, answers, roundDir);
  const figures = indexFigures(input.runDir, input.source, input.round);

  const flags = [
    ...plan.questions.flatMap((question) => flagQuestion(question, byId.get(question.id))),
    ...flagRelations(plan, figures),
  ];
  writeJsonFile(path.join(roundDir, 'flags.json'), { flags });
  closeResolvedFlags(input.runDir, input.source);
  const closed = readJsonFile(path.join(roundDir, 'flags.json'), FlagsSchema, 'missing-flags').flags;
  return { flags: closed, open: listOpenFlags(input.runDir).filter((flag) => flag.source === input.source) };
}

/** Returns every flag of every source and round that no follow-up has closed. */
export function listOpenFlags(runDir: string): OpenFlag[] {
  return listSources(runDir).flatMap((source) =>
    listRounds(runDir, source).flatMap((round) =>
      readFlags(getRoundDir(runDir, source, round))
        .filter((flag) => flag.closedBy === null)
        .map((flag) => ({ ...flag, source, round })),
    ),
  );
}

// region | Helpers

/**
 * Sets `closedBy` on each flag that its follow-ups resolve. A follow-up addresses one flag kind of the question that it
 * follows, so an answer that clears one flag of a question leaves that question's other flags open.
 */
function closeResolvedFlags(runDir: string, source: string): void {
  const rounds = listRounds(runDir, source).filter((round) =>
    existsSync(path.join(getRoundDir(runDir, source, round), 'flags.json')),
  );
  const flagged = new Map<string, Set<Flag['kind']>>();
  const followers = new Map<string, string[]>();
  const checked = new Set<string>();
  for (const round of rounds) {
    const roundDir = getRoundDir(runDir, source, round);
    for (const flag of readFlags(roundDir)) {
      flagged.set(flag.question, (flagged.get(flag.question) ?? new Set()).add(flag.kind));
    }
    for (const question of readPlan(roundDir).questions) {
      checked.add(question.id);
      if (question.follows === null || question.addresses === null) continue;
      const key = flagKey(question.follows, question.addresses);
      followers.set(key, [...(followers.get(key) ?? []), question.id]);
    }
  }
  const graph = { flagged, followers, checked };
  for (const round of rounds) {
    const roundDir = getRoundDir(runDir, source, round);
    const flags = readFlags(roundDir).map((flag) => ({
      ...flag,
      closedBy: findResolver(graph, flag.question, flag.kind, new Set([flag.question])),
    }));
    writeJsonFile(path.join(roundDir, 'flags.json'), { flags });
  }
}

/** Returns what a figure counts: its `unit` when it states one, and otherwise its `counts`. */
function describeUnit(figure: { counts: string | null; unit?: string }): string {
  return figure.unit ?? figure.counts ?? 'an unstated unit';
}

/**
 * Returns the last follow-up that addresses a flag, once every follow-up that addresses it is resolved, and null
 * otherwise. Two flags of one kind on one question, such as two missing figures, share their follow-ups, so the flag
 * stays open until each of them is resolved.
 */
function findResolver(
  graph: FollowUpGraph,
  question: string,
  kind: Flag['kind'],
  seen: ReadonlySet<string>,
): string | null {
  const followers = graph.followers.get(flagKey(question, kind)) ?? [];
  const isEveryFollowerResolved = followers.every(
    (follower) => !seen.has(follower) && isResolved(graph, follower, new Set([...seen, follower])),
  );
  return isEveryFollowerResolved ? (followers.at(-1) ?? null) : null;
}

/** Returns the key of one flag kind of one question in a follow-up graph. */
function flagKey(question: string, kind: Flag['kind']): string {
  return `${question}:${kind}`;
}

/**
 * Returns the flags of one question against its answer. A question that asks the source what it records is flagged
 * only when it is unanswered, because its answer describes the source and does not state a figure.
 */
function flagQuestion(question: Question, answer: Answer | undefined): Flag[] {
  const flag = makeFlagFactory(question.id);
  if (answer === undefined || answer.status !== 'answered') {
    return [flag('unanswered', `the source ${answer?.status ?? 'did not answer'}`)];
  }
  if (isSourceQuestion(question.id)) return [];
  const flags: Flag[] = [];
  if (answer.window === null) {
    flags.push(flag('window-unstated', 'the source did not state the window that it used'));
  } else if (!isSameWindow(answer.window, question.window)) {
    flags.push(
      flag(
        'window-mismatch',
        `asked ${question.window.from} to ${question.window.to}, answered ${answer.window.from} to ${answer.window.to}`,
      ),
    );
  }
  if (answer.definitions === null) flags.push(flag('definitions-unstated', 'the source did not state its definitions'));
  if (answer.filters === null) flags.push(flag('filters-unstated', 'the source did not state its filters'));
  for (const expected of question.expected) {
    const figure = answer.figures.find((candidate) => candidate.name === expected.name);
    if (figure === undefined) {
      flags.push(flag('figure-missing', `the answer lacks the figure ${expected.name}`));
    } else if (figure.counts === null) {
      flags.push(
        flag(
          'counts-unstated',
          `${expected.name} does not state whether it counts customers, users, conversations, an amount, or another unit`,
        ),
      );
    } else if (describeUnit(figure) !== describeUnit(expected)) {
      flags.push(
        flag('counts-differ', `${expected.name} counts ${describeUnit(figure)}, asked for ${describeUnit(expected)}`),
      );
    } else if (figure.counts === 'amount' && expected.counts === 'amount') {
      if (figure.currency === null) {
        flags.push(flag('currency-unstated', `${expected.name} does not state its currency`));
      } else if (figure.currency !== expected.currency) {
        flags.push(
          flag('currency-differs', `${expected.name} is in ${figure.currency}, asked for ${expected.currency}`),
        );
      }
    }
  }
  return flags;
}

/**
 * Returns a flag for each relation whose parts, all answered, do not sum to its total within the tolerance. The flag
 * names the round's question that addresses a totals flag, when the relation references one, so that a follow-up whose
 * figures still do not add up is not resolved; otherwise it names the first question of the round that the relation
 * references.
 */
function flagRelations(plan: QuestionPlan, figures: ReadonlyMap<string, number>): Flag[] {
  const roundQuestions = new Set(plan.questions.map((question) => question.id));
  const totalsFollowUps = new Set(
    plan.questions
      .filter((question) => question.addresses === 'totals-do-not-reconcile')
      .map((question) => question.id),
  );
  const flags: Flag[] = [];
  for (const relation of plan.reconcile) {
    const total = figures.get(relation.total);
    const parts = relation.parts.map((part) => figures.get(part));
    if (total === undefined || parts.includes(undefined)) continue;
    const sum = parts.reduce<number>((accumulator, part) => accumulator + (part ?? 0), 0);
    if (Math.abs(sum - total) <= relation.tolerance) continue;
    const references = [relation.total, ...relation.parts].map((reference) => reference.split('.', 1)[0] ?? '');
    const question =
      references.find((id) => totalsFollowUps.has(id)) ??
      references.find((id) => roundQuestions.has(id)) ??
      references[0] ??
      '';
    flags.push(
      makeFlagFactory(question)(
        'totals-do-not-reconcile',
        `${relation.id}: the parts (${relation.parts.join(', ')}) sum to ${sum}, the total ${relation.total} is ${total}`,
      ),
    );
  }
  return flags;
}

/** Indexes a round's answers by question, refusing a duplicate and an answer to a question that the plan lacks. */
function indexAnswers(plan: QuestionPlan, answers: Answers, roundDir: string): Map<string, Answer> {
  const planned = new Set(plan.questions.map((question) => question.id));
  const byId = new Map<string, Answer>();
  for (const answer of answers.answers) {
    if (!planned.has(answer.id)) {
      throw new CommandError('unknown-question', `${roundDir}/answers.json answers ${answer.id}, which the plan lacks`);
    }
    if (byId.has(answer.id))
      throw new CommandError('invalid-input', `${roundDir}/answers.json answers ${answer.id} twice`);
    byId.set(answer.id, answer);
  }
  return byId;
}

/** Indexes the figures of every answered question of a source, up to and including a round, by `{question}.{name}`. */
function indexFigures(runDir: string, source: string, lastRound: number): Map<string, number> {
  const figures = new Map<string, number>();
  for (const round of listRounds(runDir, source)) {
    if (round > lastRound) continue;
    const file = path.join(getRoundDir(runDir, source, round), 'answers.json');
    if (!existsSync(file)) continue;
    for (const answer of readJsonFile(file, AnswersSchema, 'missing-transcription').answers) {
      if (answer.status !== 'answered') continue;
      for (const figure of answer.figures) figures.set(`${answer.id}.${figure.name}`, figure.value);
    }
  }
  return figures;
}

/** Returns whether a checked question is answered without a flag, or has a resolver for each kind of its flags. */
function isResolved(graph: FollowUpGraph, question: string, seen: ReadonlySet<string>): boolean {
  if (!graph.checked.has(question)) return false;
  const kinds = [...(graph.flagged.get(question) ?? [])];
  return kinds.every((kind) => findResolver(graph, question, kind, seen) !== null);
}

/** Returns whether two windows name the same dates. */
function isSameWindow(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
  return Date.parse(a.from) === Date.parse(b.from) && Date.parse(a.to) === Date.parse(b.to);
}

/** Returns a function that builds an open flag of one question. */
function makeFlagFactory(question: string): (kind: Flag['kind'], detail: string) => Flag {
  return (kind, detail) => ({ question, kind, detail, closedBy: null });
}

/** Reads a round's flags, or none when the round has not been checked. */
function readFlags(roundDir: string): Flag[] {
  const file = path.join(roundDir, 'flags.json');
  return existsSync(file) ? readJsonFile(file, FlagsSchema, 'missing-flags').flags : [];
}

/** Reads a round's question plan. */
function readPlan(roundDir: string): QuestionPlan {
  return readJsonFile(path.join(roundDir, 'plan.json'), QuestionPlanSchema, 'missing-plan');
}

// endregion | Helpers

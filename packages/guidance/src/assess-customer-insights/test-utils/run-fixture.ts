import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { getRoundDir, writeJsonFile } from '../run-files.ts';
import type { Answers, Finding, QuestionPlan } from '../schemas.ts';

type Answer = Answers['answers'][number];

type Question = QuestionPlan['questions'][number];

export const WINDOW = { from: '2026-01-01', to: '2026-06-30' };

/** Returns a clean answer to a question: answered in its window, with stated definitions, filters, and units. */
export function buildAnswer(question: Question, overrides: Partial<Answer> = {}): Answer {
  return {
    id: question.id,
    status: 'answered',
    window: question.window,
    definitions: 'A paying account has an active subscription.',
    filters: 'Test accounts excluded.',
    figures: question.expected.map((figure, index) => ({
      name: figure.name,
      value: 10 * (index + 1),
      counts: figure.counts,
    })),
    ...overrides,
  };
}

/** Returns a finding in the brief's schema that cites one answered question. */
export function buildFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'RC01',
    lens: 'Retention and churn',
    claim: 'Monthly plans churn faster than annual plans.',
    metric: { name: 'six-month retention', counts: 'customers', window: WINDOW, value: '62% against 88%' },
    evidence: [{ source: 'billing', question: 'RC-1-01', figure: 'paying' }],
    strength: 'moderate',
    impact: { decision: 'Whether to push annual plans', level: 'high' },
    testsConsidered: [{ test: 'seasonality', result: 'The window spans two quarters.' }],
    nextStep: 'Ask for the same split over 12 months.',
    ...overrides,
  };
}

/** Returns a question that expects one figure, counted as customers. */
export function buildQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: 'RC-1-01',
    lens: 'Retention and churn',
    text: 'How many accounts were paying at the end of each month?',
    follows: null,
    window: WINDOW,
    expected: [{ name: 'paying', counts: 'customers' }],
    ...overrides,
  };
}

/** Creates a run directory under a scratch directory and returns its path. */
export function makeRunDir(): string {
  const runDir = path.join(makeScratchDir('customer-insights-'), 'run');
  mkdirSync(path.join(runDir, 'lenses'), { recursive: true });
  writeJsonFile(path.join(runDir, 'run.json'), { briefVersion: 1, createdAt: '2026-12-18T00:00:00.000Z', stages: {} });
  return runDir;
}

/**
 * Writes one relay round: its plan, its saved answers text, a clean ingestion, and its transcribed answers. Returns the
 * round's directory.
 */
export function writeRound(input: {
  runDir: string;
  source?: string;
  round?: number;
  questions: Question[];
  answers: Answer[];
  reconcile?: QuestionPlan['reconcile'];
}): string {
  const source = input.source ?? 'billing';
  const round = input.round ?? 1;
  const roundDir = getRoundDir(input.runDir, source, round);
  writeJsonFile(path.join(roundDir, 'plan.json'), {
    source,
    round,
    questions: input.questions,
    reconcile: input.reconcile ?? [],
  });
  writeFileSync(path.join(roundDir, 'answers.md'), 'Paying accounts: 120\n');
  writeJsonFile(path.join(roundDir, 'ingest.json'), {
    ingested: true,
    acceptedVisible: false,
    hits: [],
    scannedAt: '2026-12-18T00:00:00.000Z',
  });
  writeJsonFile(path.join(roundDir, 'answers.json'), { answers: input.answers });
  return roundDir;
}

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { stringify as stringifyYaml } from 'yaml';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import type { TestAccountMarker } from '../dump-schemas.ts';
import type { Finding, ThemeEvidence } from '../finding-schemas.ts';
import { getRoundDir, writeJsonFile } from '../run-files.ts';
import type { Answers, FeatureArea, QuestionPlan } from '../schemas.ts';

type Answer = Answers['answers'][number];

type Question = QuestionPlan['questions'][number];

/** A context item that awaits the developer's answer. */
export const PENDING_ITEM = { value: null, source: 'pending' } as const;

/** The relay source that the fixture inputs list, with a message limit so that the inputs pass the stage 0 gate. */
export const RELAY_SOURCE = {
  id: 'billing',
  kind: 'relay',
  domain: 'billing',
  name: 'Billing agent',
  access: 'The developer asks it in chat',
  messageLimit: 4000,
} as const;

/** The context of fixture inputs, with every item settled. */
export const SETTLED_CONTEXT = {
  'research-questions': { value: 'Whether to push annual plans', source: 'ticket' },
  'business-model': { value: 'Monthly and annual plans', source: 'developer' },
  window: { value: '2026-01-01 to 2026-06-30', source: 'ticket' },
  sources: { value: 'The billing agent', source: 'ticket' },
  'terms-and-consent': { value: 'Aggregates only', source: 'developer' },
  'protected-fields': { value: 'Emails and names', source: 'developer' },
  'metric-definitions': { value: 'An active account has a paid subscription', source: 'ticket' },
} as const;

/** A second-source result for a finding that the run's other sources could not test. */
export const UNTESTED_SECOND_SOURCE = {
  result: 'cannot-test',
  argument: 'The run does not have another source that records churn.',
} as const;

export const WINDOW = { from: '2026-01-01', to: '2026-06-30' };

/** Returns a clean answer to a question: answered in its window, with stated definitions, filters, and units. */
export function buildAnswer(question: Question, overrides: Partial<Answer> = {}): Answer {
  return {
    id: question.id,
    status: 'answered',
    window: question.window,
    definitions: 'A paying account has an active subscription.',
    filters: 'Test accounts excluded.',
    figures: question.expected.map((figure, index) => ({ ...figure, value: 10 * (index + 1) })),
    tables: [],
    ...overrides,
  };
}

/** Returns a finding in the brief's schema that cites one answered question. */
export function buildFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'RC-F01',
    lens: 'Retention and churn',
    claim: 'Monthly plans churn faster than annual plans.',
    meaning: 'Of 100 monthly customers, 62 still paid after six months; of 100 annual customers, 88 did.',
    metric: { name: 'six-month retention', counts: 'customers', window: WINDOW, value: '62% against 88%' },
    evidence: [{ source: 'billing', question: 'RC-1-01', figure: 'paying' }],
    strength: 'moderate',
    impact: { question: 'Whether to push annual plans', level: 'high' },
    testsConsidered: [{ test: 'seasonality', result: 'The window spans two quarters.' }],
    nextStep: 'Ask for the same split over 12 months.',
    ...overrides,
  };
}

/**
 * Returns the data of an `inputs.md` YAML block that settles every context item and lists the relay source `billing`
 * with its message limit, with any top-level key replaced by `overrides`.
 */
export function buildInputsData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ticket: '#1',
    lenses: ['lenses/retention-and-churn.md'],
    sampleThreshold: 30,
    sources: [{ ...RELAY_SOURCE }],
    context: SETTLED_CONTEXT,
    ...overrides,
  };
}

/** Returns a question that expects one figure, counted as customers. */
export function buildQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: 'RC-1-01',
    lens: 'Retention and churn',
    entry: 'RC01',
    text: 'How many accounts were paying at the end of each month?',
    follows: null,
    addresses: null,
    window: WINDOW,
    expected: [{ name: 'paying', counts: 'customers' }],
    ...overrides,
  };
}

/** Returns evidence that cites the theme `T01` of the source `intercom` and quotes one excerpt. */
export function buildThemeEvidence(overrides: Partial<ThemeEvidence> = {}): ThemeEvidence {
  return {
    source: 'intercom',
    theme: 'T01',
    excerpts: [{ conversation: 'C0001', text: 'shows the wrong total' }],
    ...overrides,
  };
}

/** Creates a run directory under a scratch directory and returns its path. */
export function makeRunDir(): string {
  const runDir = path.join(makeScratchDir('customer-insights-'), 'run');
  mkdirSync(path.join(runDir, 'lenses'), { recursive: true });
  writeJsonFile(path.join(runDir, 'run.json'), { briefVersion: 1, createdAt: '2026-12-18T00:00:00.000Z', stages: {} });
  writeInputs(runDir);
  return runDir;
}

/**
 * Writes an `inputs.md` that settles every context item and lists the relay source `billing` and any extra sources,
 * with a `protected-fields` value, feature areas, and test-account markers that a test may replace.
 */
export function writeInputs(
  runDir: string,
  extraSources: readonly string[] = [],
  protectedFields = 'Emails and names',
  featureAreas: readonly FeatureArea[] = [],
  testAccounts: readonly TestAccountMarker[] = [],
): void {
  writeFileSync(
    path.join(runDir, 'inputs.md'),
    [
      '# Inputs',
      '',
      '```yaml',
      'ticket: "#1"',
      'lenses: [lenses/retention-and-churn.md]',
      'sampleThreshold: 30',
      'sources:',
      `  - ${JSON.stringify(RELAY_SOURCE)}`,
      ...extraSources.map((source) => `  - ${source}`),
      'context:',
      '  research-questions: { value: Whether to push annual plans, source: ticket }',
      '  business-model: { value: Monthly and annual plans, source: developer }',
      '  window: { value: 2026-01-01 to 2026-06-30, source: ticket }',
      '  sources: { value: The billing agent, source: ticket }',
      '  terms-and-consent: { value: Aggregates only, source: developer }',
      `  protected-fields: { value: "${protectedFields}", source: developer }`,
      '  metric-definitions: { value: null, source: open-question, openQuestion: { source: billing, question: RC-1-01 } }',
      `featureAreas: ${JSON.stringify(featureAreas)}`,
      `testAccounts: ${JSON.stringify(testAccounts)}`,
      '```',
      '',
    ].join('\n'),
  );
}

/** Writes an `inputs.md` whose YAML block is `data`, such as the result of `buildInputsData`. */
export function writeInputsData(runDir: string, data: Record<string, unknown>): void {
  writeFileSync(
    path.join(runDir, 'inputs.md'),
    ['# Inputs', '', '```yaml', stringifyYaml(data).trimEnd(), '```', ''].join('\n'),
  );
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
  terms?: string;
}): string {
  const source = input.source ?? 'billing';
  const round = input.round ?? 1;
  const roundDir = getRoundDir(input.runDir, source, round);
  writeJsonFile(path.join(roundDir, 'plan.json'), {
    source,
    round,
    terms: input.terms ?? 'State the window, the definitions, and the filters of each answer.',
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

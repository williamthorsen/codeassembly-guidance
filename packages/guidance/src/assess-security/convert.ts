/**
 * Converts a finished first review that predates the records into a run directory that contains only
 * `records.jsonl`, which a retest names as its predecessor. `content/skills/_data/security-review/retest-design.md`,
 * under "Earlier runs", states the design.
 */
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { CommandError } from './command-error.ts';
import {
  buildRulings,
  buildTexts,
  ReportDispositionSchema,
  type RulingInput,
  toObservation,
} from './convert-records.ts';
import { MERGED_FILE } from './data-commands.ts';
import { RefutationSchema } from './input-schemas.ts';
import { readLenses } from './lens-file.ts';
import { readLensReports } from './lens-reports.ts';
import { MergedFileSchema, type MergedItem } from './merge-schemas.ts';
import { buildObservations } from './observations.ts';
import { ChallengeSchema, RecommendationsSchema } from './queue-input-schemas.ts';
import type { QueueRowType } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { type AppendableRecordInput, appendRecord, appendRecords } from './records.ts';
import { RECORDS_FILE } from './records-file.ts';
import { RecordInputSchema } from './records-schemas.ts';
import { HELPER, sealRun } from './records-seal.ts';
import { ConsolidationsSchema, FindingTextsSchema } from './report-input-schemas.ts';
import { CHALLENGES_DIR, RECOMMENDATIONS_FILE, REFUTATION_FILE } from './run-files.ts';
import { RUN_RECORD_FILE } from './run-record.ts';

/** What `convert` reads and where it writes. */
export interface ConvertOptions {
  /** The finished run, which `convert` never changes. */
  runDir: string;
  /** The new run directory, which must not exist or must be empty. */
  out: string;
  brief: string;
  /** The reviewer's consolidations, as `consolidations.json` states them, or undefined. */
  consolidations: string | undefined;
  /** The reviewer's approved client-facing texts, as `finding-texts.json` states them, or undefined. */
  findingTexts: string | undefined;
  now: Date;
}

/** What `convert` wrote, by kind, and the findings that its seal minted. */
export interface ConvertResult {
  ok: true;
  runId: string;
  out: string;
  observations: number;
  advisory: { refutation: number; recommendation: number; challenge: number };
  rulings: { confirmed: number; rejected: number; consolidated: number };
  texts: number;
  skipped: Partial<Record<QueueRowType, number>>;
  minted: Array<{ finding: string; observation: string }>;
}

/**
 * Reads the finished run in `options.runDir` and writes its records into `options.out`: the run record, an observation
 * per merged item, the refutations, recommendations, and challenges on its finding rows, a ruling per finding row of
 * the report section, the approved texts, and a seal that mints the findings that the report delivered. Every refusal
 * comes before the first write, and a failure after it removes `options.out`.
 */
export function convertRun(options: ConvertOptions): ConvertResult {
  const record = readFinishedRun(options);
  const items = readInput(path.join(options.runDir, MERGED_FILE), MergedFileSchema).items;
  const reports = readLensReports(options.runDir);
  const lenses = readLenses(reports, path.dirname(options.brief));
  const consolidations = readOptional(options.consolidations, ConsolidationsSchema);
  const texts = readOptional(options.findingTexts, FindingTextsSchema);
  const skipped: Partial<Record<QueueRowType, number>> = {};
  const observations = buildObservations(items, reports, lenses);
  const advisory = buildAdvisory(options.runDir, items, skipped);
  const rulings = buildRulings(record.report.dispositions, items, consolidations, texts, skipped);
  const textInputs = buildTexts(texts, record.report.dispositions);
  const inputs: AppendableRecordInput[] = [...observations, ...advisory, ...rulings, ...textInputs];
  for (const input of inputs) checkInput(input);
  const exported = record.export;
  try {
    const manifest = appendRecord(
      options.out,
      {
        type: 'run',
        by: HELPER,
        commit: exported.commit,
        scope: exported.scope,
        exclude: exported.exclude ?? [],
        predecessor: null,
      },
      options.now,
    );
    appendRecords(options.out, inputs, options.now);
    const seal = sealRun(options.out, options.now, { requireTexts: false });
    return {
      ok: true,
      runId: manifest.type === 'run' ? manifest.runId : '',
      out: options.out,
      observations: observations.length,
      advisory: {
        refutation: countType(advisory, 'refutation'),
        recommendation: countType(advisory, 'recommendation'),
        challenge: countType(advisory, 'challenge'),
      },
      rulings: {
        confirmed: countDecision(rulings, 'confirmed'),
        rejected: countDecision(rulings, 'rejected'),
        consolidated: countDecision(rulings, 'consolidated'),
      },
      texts: textInputs.length,
      skipped,
      minted: seal.minted.map(({ finding, observation }) => ({ finding, observation })),
    };
  } catch (error) {
    rmSync(options.out, { recursive: true, force: true });
    throw error;
  }
}

// region | Helpers

/** The parts of an older run record that `convert` reads, without the current schema's constraints. */
const FinishedRunSchema = z.looseObject({
  briefVersion: z.number().int().positive(),
  export: z
    .looseObject({
      commit: z.string().min(1),
      scope: z.array(z.string().min(1)).min(1),
      exclude: z.array(z.string().min(1)).optional(),
    })
    .optional(),
  report: z.looseObject({ dispositions: z.array(ReportDispositionSchema) }).optional(),
});

/**
 * Builds the refutation of each merged item, and the recommendation and the challenge of each finding row, as
 * advisory records on its observation, `O{nn}` for `M{nn}`. A recommendation of another row type is counted in
 * `skipped`.
 */
function buildAdvisory(
  runDir: string,
  items: readonly MergedItem[],
  skipped: Partial<Record<QueueRowType, number>>,
): AppendableRecordInput[] {
  const merged = new Set(items.map(({ id }) => id));
  function requireItem(row: string, file: string): string {
    if (!merged.has(row)) throw new CommandError('invalid-input', `${file}: no merged item has ID ${row}`);
    return toObservation(row);
  }
  const advisory: AppendableRecordInput[] = [];
  const refutation = readOptional(existing(path.join(runDir, REFUTATION_FILE)), RefutationSchema);
  const verdicts = refutation?.items ?? [];
  for (const { item, ...verdict } of verdicts) {
    advisory.push({ type: 'refutation', by: HELPER, observation: requireItem(item, REFUTATION_FILE), ...verdict });
  }
  const recommendations = readOptional(existing(path.join(runDir, RECOMMENDATIONS_FILE)), RecommendationsSchema);
  const entries = recommendations?.items ?? [];
  for (const { row, ...entry } of entries) {
    const type = classifyRow(row);
    if (type !== 'finding') {
      skipped[type] = (skipped[type] ?? 0) + 1;
      continue;
    }
    advisory.push({
      type: 'recommendation',
      by: HELPER,
      observation: requireItem(row, RECOMMENDATIONS_FILE),
      ...entry,
    });
  }
  for (const file of listChallengeFiles(runDir)) {
    for (const { row, ...challenge } of readInput(file, ChallengeSchema).items) {
      advisory.push({ type: 'challenge', by: HELPER, observation: requireItem(row, file), ...challenge });
    }
  }
  return advisory;
}

/** Refuses an input that its record's schema refuses, naming the record and its observation. */
function checkInput(input: AppendableRecordInput): void {
  const parsed = RecordInputSchema.safeParse(input);
  if (parsed.success) return;
  const subject = 'observation' in input && input.observation !== null ? ` on ${input.observation}` : '';
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  throw new CommandError('invalid-input', `the ${input.type} record${subject} is invalid: ${issues}`);
}

/** Returns a queue row's type from the prefix of its ID. */
function classifyRow(row: string): QueueRowType {
  if (/^M\d/.test(row)) return 'finding';
  if (/^U\d/.test(row)) return 'untraced-flow';
  if (/^C\d/.test(row)) return 'sensitive-code';
  if (/^G\d/.test(row)) return 'coverage';
  return 'dismissed-lead';
}

/** Counts the rulings of one decision. */
function countDecision(rulings: readonly RulingInput[], decision: RulingInput['ruling']['decision']): number {
  return rulings.filter(({ ruling }) => ruling.decision === decision).length;
}

/** Counts the inputs of one record type. */
function countType(inputs: readonly AppendableRecordInput[], type: AppendableRecordInput['type']): number {
  return inputs.filter((input) => input.type === type).length;
}

/** Returns the file when it exists, and undefined otherwise. */
function existing(file: string): string | undefined {
  return existsSync(file) ? file : undefined;
}

/** Lists the challenge files of the run, `challenges/challenge-*.json`, in name order. */
function listChallengeFiles(runDir: string): string[] {
  const dir = path.join(runDir, CHALLENGES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^challenge-.*\.json$/.test(name))
    .toSorted()
    .map((name) => path.join(dir, name));
}

/**
 * Reads the run record of a finished first review, refusing an unfinished run, one that already has records, a
 * retest, and an `out` that would change the run or that already contains files.
 */
function readFinishedRun(options: ConvertOptions): z.infer<typeof FinishedRunSchema> & {
  export: NonNullable<z.infer<typeof FinishedRunSchema>['export']>;
  report: NonNullable<z.infer<typeof FinishedRunSchema>['report']>;
} {
  const { runDir, out } = options;
  const fromRunDir = path.relative(runDir, out);
  if (!fromRunDir.startsWith('..') && !path.isAbsolute(fromRunDir)) {
    throw new CommandError('invalid-args', '--out may not be the run directory or inside it');
  }
  if (existsSync(out) && readdirSync(out).length > 0) {
    throw new CommandError('invalid-args', `--out ${out} is not empty`);
  }
  if (existsSync(path.join(runDir, RECORDS_FILE))) {
    throw new CommandError('invalid-args', `${runDir} already has records; a retest follows it directly`);
  }
  const file = path.join(runDir, RUN_RECORD_FILE);
  if (!existsSync(file)) throw new CommandError('invalid-args', `${runDir} does not contain ${RUN_RECORD_FILE}`);
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof raw === 'object' && raw !== null && 'earlierRun' in raw) {
    throw new CommandError(
      'invalid-args',
      `${runDir} is a brief 13 or 14 retest, whose findings the records cannot follow up; convert its first review`,
    );
  }
  const parsed = FinishedRunSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new CommandError('invalid-input', `${file} is invalid: ${issues}`);
  }
  const { export: exported, report } = parsed.data;
  if (report === undefined) {
    throw new CommandError('invalid-args', `${runDir} is unfinished: its run record has no report section`);
  }
  if (exported === undefined) throw new CommandError('invalid-input', `${file} has no export section`);
  return { ...parsed.data, export: exported, report };
}

/** Reads an optional input file against its schema, or returns undefined without one. */
function readOptional<Schema extends z.ZodType>(file: string | undefined, schema: Schema): z.infer<Schema> | undefined {
  return file === undefined ? undefined : readInput(file, schema);
}

// endregion | Helpers

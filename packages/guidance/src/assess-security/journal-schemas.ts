/**
 * The entries of a run's journal, `journal.jsonl` in the run directory: one schema of canonical data per event type.
 */
import type { JournalEntry } from '@williamthorsen/readout-journal';
import { z } from 'zod';

import { CONFIDENCES, QUEUE_DISPOSITIONS, ScoreSchema, SEVERITIES } from './input-schemas.ts';
import { PURPOSES, QUEUE_ROW_TYPES, READING_DEPTHS, STAGE_NUMBERS } from './schemas.ts';

/** The stage that was open when the event happened, or null outside every stage. */
const StageSchema = z.enum(STAGE_NUMBERS).nullable();

const LineSchema = z.number().int().positive().nullable();

/** A run-directory-relative file that holds the text that the entry leaves out, such as a reason. */
const ReasonInSchema = z.string().min(1);

/** The data of the scanner entries. A scanner's reason for not running is in `run.json`. */
const ScannerDataSchema = z.strictObject({
  stage: StageSchema,
  name: z.string().min(1),
  version: z.string().min(1).nullable(),
  results: z.number().int().nonnegative(),
});

/** The note of an agent's entry, which `journal` checks for values before it appends the entry. */
const AgentDataSchema = z.strictObject({ stage: StageSchema, note: z.string().min(1) });

/** The data of each event type that the helper derives from a command's change to the run. */
const HELPER_EVENT_DATA = {
  'challenge-received': z.strictObject({
    stage: StageSchema,
    verdict: z.enum(['agree', 'disagree']),
    disposition: z.enum(QUEUE_DISPOSITIONS).nullable(),
  }),
  'challenges-batched': z.strictObject({
    stage: StageSchema,
    batches: z.number().int().nonnegative(),
    rows: z.number().int().nonnegative(),
  }),
  'coverage-computed': z.strictObject({
    stage: StageSchema,
    reports: z.number().int().nonnegative(),
    readable: z.number().int().nonnegative(),
    read: z.number().int().nonnegative(),
    complete: z.boolean(),
  }),
  'disposition-recorded': z.strictObject({
    stage: StageSchema,
    rowType: z.enum(QUEUE_ROW_TYPES),
    disposition: z.enum(QUEUE_DISPOSITIONS),
    severity: z.enum(SEVERITIES).nullable(),
    acceptedRecommendation: z.boolean().nullable(),
    reasonIn: ReasonInSchema,
  }),
  'item-merged': z.strictObject({
    stage: StageSchema,
    label: z.string().min(1),
    sources: z.array(z.string().min(1)),
    severities: z.array(z.enum(SEVERITIES)),
    confidence: z.enum(CONFIDENCES),
    file: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: LineSchema,
  }),
  'lead-dismissed': z.strictObject({
    stage: StageSchema,
    tool: z.string().min(1),
    rule: z.string().min(1),
    file: z.string().min(1).nullable(),
    startLine: LineSchema,
    reasonIn: ReasonInSchema,
  }),
  'lens-finding': z.strictObject({
    stage: StageSchema,
    report: z.string().min(1),
    finding: z.string().min(1),
    label: z.string().min(1),
    entry: z.string().min(1),
    likelihood: ScoreSchema,
    impact: ScoreSchema,
    confidence: z.enum(CONFIDENCES),
    file: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: LineSchema,
  }),
  'lens-report-received': z.strictObject({
    stage: StageSchema,
    label: z.string().min(1),
    filesRead: z.number().int().nonnegative(),
    findings: z.number().int().nonnegative(),
    writtenAt: z.string().min(1).nullable(),
  }),
  'overlap-joined': z.strictObject({ stage: StageSchema }),
  'overlap-kept-apart': z.strictObject({ stage: StageSchema }),
  'personal-data-result': z.strictObject({
    stage: StageSchema,
    class: z.string().min(1),
    file: z.string().min(1).nullable(),
    startLine: LineSchema,
  }),
  'queue-built': z.strictObject({
    stage: StageSchema,
    rows: z.number().int().nonnegative(),
    recommended: z.number().int().nonnegative(),
  }),
  'reading-depth-set': z.strictObject({ stage: StageSchema, depth: z.enum(READING_DEPTHS), reasonIn: ReasonInSchema }),
  'reading-guide-received': z.strictObject({ stage: StageSchema }),
  'reading-guides-batched': z.strictObject({
    stage: StageSchema,
    batches: z.number().int().nonnegative(),
    files: z.number().int().nonnegative(),
  }),
  'recommendation-recorded': z.strictObject({
    stage: StageSchema,
    rowType: z.enum(QUEUE_ROW_TYPES),
    disposition: z.enum(QUEUE_DISPOSITIONS),
    reasonIn: ReasonInSchema,
  }),
  'refutation-received': z.strictObject({
    stage: StageSchema,
    verdict: z.enum(['upheld', 'disputed']),
    severity: z.enum(SEVERITIES),
  }),
  'refuter-input-written': z.strictObject({ stage: StageSchema, items: z.number().int().nonnegative() }),
  'report-rendered': z.strictObject({
    stage: StageSchema,
    output: z.string().min(1),
    dispositions: z.number().int().nonnegative(),
  }),
  'scan-result': z.strictObject({
    stage: StageSchema,
    tool: z.string().min(1),
    rule: z.string().min(1),
    file: z.string().min(1).nullable(),
    startLine: LineSchema,
    place: z.enum(['tree', 'history']).nullable(),
    commit: z.string().min(1).nullable(),
    disposition: z.enum(['lead', 'out-of-scope', 'dismissed']),
  }),
  'scanner-failed': ScannerDataSchema,
  'scanner-not-run': ScannerDataSchema,
  'scanner-ran': ScannerDataSchema,
  'stage-ended': z.strictObject({ stage: z.enum(STAGE_NUMBERS) }),
  'stage-started': z.strictObject({ stage: z.enum(STAGE_NUMBERS) }),
  'tree-exported': z.strictObject({
    stage: StageSchema,
    commit: z.string().min(1),
    purpose: z.enum(PURPOSES),
    files: z.number().int().nonnegative(),
    scope: z.array(z.string().min(1)),
    exclude: z.array(z.string().min(1)),
  }),
} as const;

/** The data of each event type that the agent appends through `journal`. */
const AGENT_EVENT_DATA = {
  'client-notified': AgentDataSchema,
  correction: AgentDataSchema,
  'notice-sent': AgentDataSchema,
  'notice-withdrawn': AgentDataSchema,
  ruling: AgentDataSchema,
} as const;

/** The event types that the agent may append through `journal`. */
export const AGENT_EVENT_TYPES = [
  'client-notified',
  'correction',
  'notice-sent',
  'notice-withdrawn',
  'ruling',
] as const;

const EVENT_DATA = { ...HELPER_EVENT_DATA, ...AGENT_EVENT_DATA } as const;

/** The map from each journal event type to its data. */
export type JournalEvents = { [K in keyof typeof EVENT_DATA]: z.infer<(typeof EVENT_DATA)[K]> };

export type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];

export type RunJournalEntry = JournalEntry<JournalEvents>;

/** Every event type, in the order in which `JournalEntrySchema` lists them. */
export const EVENT_TYPES = Object.keys(EVENT_DATA).toSorted();

/** One line of `journal.jsonl`: an event with its id, its time, and the ids of the things that it changed. */
export const JournalEntrySchema = z.discriminatedUnion('type', [
  buildEntrySchema('challenge-received'),
  buildEntrySchema('challenges-batched'),
  buildEntrySchema('client-notified'),
  buildEntrySchema('correction'),
  buildEntrySchema('coverage-computed'),
  buildEntrySchema('disposition-recorded'),
  buildEntrySchema('item-merged'),
  buildEntrySchema('lead-dismissed'),
  buildEntrySchema('lens-finding'),
  buildEntrySchema('lens-report-received'),
  buildEntrySchema('notice-sent'),
  buildEntrySchema('notice-withdrawn'),
  buildEntrySchema('overlap-joined'),
  buildEntrySchema('overlap-kept-apart'),
  buildEntrySchema('personal-data-result'),
  buildEntrySchema('queue-built'),
  buildEntrySchema('reading-depth-set'),
  buildEntrySchema('reading-guide-received'),
  buildEntrySchema('reading-guides-batched'),
  buildEntrySchema('recommendation-recorded'),
  buildEntrySchema('refutation-received'),
  buildEntrySchema('refuter-input-written'),
  buildEntrySchema('report-rendered'),
  buildEntrySchema('ruling'),
  buildEntrySchema('scan-result'),
  buildEntrySchema('scanner-failed'),
  buildEntrySchema('scanner-not-run'),
  buildEntrySchema('scanner-ran'),
  buildEntrySchema('stage-ended'),
  buildEntrySchema('stage-started'),
  buildEntrySchema('tree-exported'),
]);

// region | Helpers

/** Builds the entry schema of one event type from its data schema. */
function buildEntrySchema<K extends keyof typeof EVENT_DATA>(type: K) {
  return z.strictObject({
    type: z.literal(type),
    id: z.string().regex(/^entry-\d+$/),
    at: z.iso.datetime(),
    subjects: z.array(z.string().min(1)),
    data: EVENT_DATA[type],
  });
}

// endregion | Helpers

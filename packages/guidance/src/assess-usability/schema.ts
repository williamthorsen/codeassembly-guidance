import { z } from 'zod';

/** The stages of a report, in order. `assessed` is the report file itself; every later stage adds records. */
export const STAGE_IDS = ['assessed', 'triaged', 'prototyped', 'developed'] as const;

export type StageId = (typeof STAGE_IDS)[number];

/** The closed set of effects that a finding can have on the user. The report file supplies their order and labels. */
export const EFFECT_IDS = ['blocks', 'slows', 'confuses', 'polish'] as const;

export type EffectId = (typeof EFFECT_IDS)[number];

/** The outcomes of a use case that a lens walked. */
export const OUTCOME_IDS = ['failed', 'friction', 'completed', 'not-exercised'] as const;

export type OutcomeId = (typeof OUTCOME_IDS)[number];

const Text = z.string().min(1);

const TermSchema = z.strictObject({ id: Text, label: Text, definition: Text });

const DispositionRecordSchema = z.strictObject({
  stage: z.literal('triaged'),
  type: z.literal('disposition'),
  subject: Text,
  disposition: z.enum(['ticket', 'deferred', 'declined']),
  ticket: Text.optional(),
  note: Text.optional(),
});

const SolutionRecordSchema = z.strictObject({
  stage: z.enum(['triaged', 'prototyped', 'developed']),
  type: z.literal('solution'),
  subject: Text,
  text: Text,
  pullRequest: Text.optional(),
  files: z.array(Text).optional(),
  demo: Text.optional(),
});

/** The shape of a usability report file. `validateReport` adds the checks that span collections. */
export const ReportSchema = z.strictObject({
  schema: z.literal(1),
  subject: z.strictObject({
    product: Text,
    target: Text,
    medium: Text,
    repository: Text,
    ticket: Text,
    commit: Text,
    assessedOn: z.iso.date(),
    evidenceRoot: Text,
  }),
  vocabulary: z.strictObject({
    effects: z.array(TermSchema.extend({ id: z.enum(EFFECT_IDS) })),
    kinds: z.array(TermSchema).min(1),
    reach: Text,
  }),
  lenses: z.array(z.strictObject({ id: Text, name: Text })),
  useCases: z.array(
    z.strictObject({ id: Text, lens: Text, title: Text, outcome: z.enum(OUTCOME_IDS), note: Text.optional() }),
  ),
  findings: z.array(
    z.strictObject({
      id: Text,
      effect: z.enum(EFFECT_IDS),
      kind: Text,
      area: Text,
      grouping: Text.optional(),
      title: Text,
      where: Text,
      observed: Text,
      expected: Text,
      sources: z.array(Text).min(1),
      useCases: z.array(Text),
      evidence: z.array(Text),
    }),
  ),
  groupings: z.array(z.strictObject({ id: Text, title: Text })),
  ideas: z.array(z.strictObject({ id: Text, lens: Text, relates: z.array(Text), text: Text })),
  unknowns: z.array(Text),
  method: Text,
  client: z
    .strictObject({ summary: Text.optional(), scope: Text.optional(), limits: z.array(Text).optional() })
    .optional(),
  records: z.array(z.discriminatedUnion('type', [DispositionRecordSchema, SolutionRecordSchema])),
});

export type Report = z.infer<typeof ReportSchema>;

export type ReportRecord = Report['records'][number];

export type DispositionRecord = z.infer<typeof DispositionRecordSchema>;

export type SolutionRecord = z.infer<typeof SolutionRecordSchema>;

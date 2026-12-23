/**
 * The files that the reviewer writes for the report stage: the dispositions, the consolidations, the finding texts, and
 * the report notes.
 */
import { z } from 'zod';

import { ApprovedLocationsSchema, SEVERITIES, WeaknessSchema } from './input-schemas.ts';
import { checkEntries, FINDING_ROW_ID, QueueEntrySchema, RowIdSchema } from './queue-input-schemas.ts';
import { ThemesSchema } from './report-themes.ts';

/** The client's decisions on the risk of an earlier finding. */
export const ACCEPTANCE_DECISIONS = ['accepted', 'withdrawn'] as const;

/** The outcomes of a follow-up of an earlier finding. */
export const FOLLOW_UP_OUTCOMES = ['open', 'fixed', 'false-positive', 'not-retested', 'duplicate-of'] as const;

/** An earlier finding's ID, which is also the ID of its follow-up row. */
const EarlierFindingIdSchema = z.string().regex(/^M\d{2,}$/, 'expected M followed by two or more digits');

/** The reviewer's outcome for one follow-up row, which `rule` records as a follow-up. */
const FollowUpEntrySchema = z.strictObject({
  finding: EarlierFindingIdSchema.describe('The follow-up row: the earlier finding.'),
  outcome: z.enum(FOLLOW_UP_OUTCOMES),
  observation: EarlierFindingIdSchema.optional().describe(
    "The finding row whose observation the outcome rests on, in place of the row's link.",
  ),
  duplicateOf: EarlierFindingIdSchema.optional().describe('The finding that `duplicate-of` names.'),
  reason: z.string().trim().min(1),
  reviewer: z.string().trim().min(1).optional().describe("Overrides the file's reviewer for this follow-up."),
});

/** The client's decision on the risk of one earlier finding, which `rule` records as an acceptance. */
const AcceptanceEntrySchema = z.strictObject({
  finding: EarlierFindingIdSchema.describe('The earlier finding whose risk the client decided on.'),
  decision: z.enum(ACCEPTANCE_DECISIONS),
  decidedBy: z.string().trim().min(1).describe('The person at the client who made the decision.'),
  decidedOn: z.iso.date().describe('The date of the decision.'),
  severity: z.enum(SEVERITIES).optional().describe('The severity accepted: required by `accepted` alone.'),
  reviewer: z.string().trim().min(1).optional().describe("Overrides the file's reviewer for this acceptance."),
});

/** The longest title that a finding's client-facing text takes, since the report uses it as a heading. */
export const FINDING_TITLE_MAX_LENGTH = 120;

/** The client-facing text that the reviewer approved for each finding row, which `rule` records. */
export const FindingTextsSchema = z
  .strictObject({
    reviewer: z.string().trim().min(1),
    texts: z.array(
      z.strictObject({
        row: RowIdSchema.regex(FINDING_ROW_ID, 'a finding text names a finding row'),
        title: z.string().trim().min(1).max(FINDING_TITLE_MAX_LENGTH),
        description: z.string().trim().min(1).describe('The flaw in plain words, leading with its consequence.'),
        attackPath: z.string().trim().min(1),
        fix: z.string().trim().min(1),
        locations: ApprovedLocationsSchema.optional().describe(
          "Every location that the client was given, the primary location first, in place of the lenses' locations.",
        ),
        weakness: WeaknessSchema.optional().describe(
          'The weakness that the client was given for the finding; `rule` requires it from brief 27.',
        ),
        condition: z
          .string()
          .trim()
          .min(1)
          .nullable()
          .optional()
          .describe(
            "The condition that the client was given for the finding's severity, which `convert` records in its ruling; `rule` refuses it, because a live run's condition is its disposition's.",
          ),
        reviewer: z.string().trim().min(1).optional().describe("Overrides the file's reviewer for this row."),
      }),
    ),
  })
  .superRefine((file, context) => {
    const rows = new Set<string>();
    for (const [index, { row }] of file.texts.entries()) {
      if (rows.has(row))
        context.addIssue({ code: 'custom', path: ['texts', index, 'row'], message: `duplicate row ${row}` });
      rows.add(row);
    }
  });

/**
 * The findings that the reviewer consolidated by hand in a run that predates the records, each into the finding rows
 * that absorb it, which `convert` records as consolidated rulings.
 */
export const ConsolidationsSchema = z
  .strictObject({
    reviewer: z.string().trim().min(1),
    consolidations: z.array(
      z.strictObject({
        row: RowIdSchema.regex(FINDING_ROW_ID, 'a consolidation names a finding row'),
        into: z
          .array(RowIdSchema.regex(FINDING_ROW_ID, 'a consolidation names finding rows'))
          .min(1)
          .describe('Each finding row that absorbs this one.'),
        reason: z.string().trim().min(1),
        reviewer: z.string().trim().min(1).optional().describe("Overrides the file's reviewer for this row."),
      }),
    ),
  })
  .superRefine((file, context) => {
    const rows = new Set<string>();
    for (const [index, { row, into }] of file.consolidations.entries()) {
      if (rows.has(row)) {
        context.addIssue({ code: 'custom', path: ['consolidations', index, 'row'], message: `duplicate row ${row}` });
      }
      rows.add(row);
      if (into.includes(row)) {
        context.addIssue({
          code: 'custom',
          path: ['consolidations', index, 'into'],
          message: `${row} cannot be consolidated into itself`,
        });
      }
    }
  });

/**
 * The reviewer's disposition of each queue row other than a sensitive-code row or a follow-up row, the outcome of each
 * follow-up row, the client's decisions on the risk of earlier findings, and the sensitive files that the reviewer
 * read, `dispositions.json` in the run directory.
 */
export const DispositionsSchema = z
  .strictObject({
    reviewer: z.string().trim().min(1),
    items: z.array(
      QueueEntrySchema.extend({
        reviewer: z.string().trim().min(1).optional().describe("Overrides the file's reviewer for this row."),
      }),
    ),
    followUps: z
      .array(FollowUpEntrySchema)
      .optional()
      .describe('The outcome of each follow-up row; a row without one is listed before the seal.'),
    acceptances: z
      .array(AcceptanceEntrySchema)
      .optional()
      .describe("In a retest, each decision of the client to accept an earlier finding's risk, or to withdraw one."),
    read: z
      .array(z.string().trim().min(1))
      .optional()
      .describe(
        'Each sensitive-code row ID, standing for all of its files, or exported file of one that the reviewer read.',
      ),
  })
  .superRefine((file, context) => {
    checkAcceptanceEntries(file.acceptances ?? [], context);
    checkEntries(file.items, context);
    checkFollowUpEntries(file.followUps ?? [], context);
    checkReadEntries(file.read ?? [], context);
  });

export const OVERALL_RISKS = ['critical', 'high', 'medium', 'low', 'none'] as const;

/** The fields with which the report states a limit for the client, each required from brief 27. */
const ClientLimitShape = {
  area: z.string().trim().min(1).optional().describe('The part of the system that the limit concerns.'),
  findings: z.array(RowIdSchema).optional().describe('Each final finding whose verdict depends on the limit.'),
  answeredBy: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Who can answer the limit: a person or a role at the client, or another party.'),
};

/** A kebab-case key, which names a report-notes section and the template directive that places it. */
const SectionKeySchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case key');

/** An ISO calendar date, as the deliverable's cover and its document-control table state one. */
const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

/** The report notes' `document`: the facts of the deliverable's cover and its document-control table. */
const DocumentSchema = z
  .strictObject({
    client: z.string().trim().min(1).nullable().describe('The client for whom the review was made; null without one.'),
    system: z.string().trim().min(1).describe('The system that the review covers, as the client names it.'),
    classification: z.string().trim().min(1).describe("The document's classification, such as `Confidential`."),
    preparedBy: z.string().trim().min(1).describe('Who prepared the document.'),
    date: IsoDateSchema.describe("The document's date."),
    version: z.string().trim().min(1).describe("The document's current version, such as `1.0`."),
    history: z
      .array(
        z.strictObject({
          version: z.string().trim().min(1),
          date: IsoDateSchema,
          author: z.string().trim().min(1),
          change: z.string().trim().min(1).describe('What the version changed.'),
        }),
      )
      .min(1)
      .describe('The document-control table, one row per version, oldest first.'),
  })
  .optional()
  .describe("The facts of the deliverable's cover; `report` requires it from brief 28.");

/**
 * The run's stage 6 judgments, `report-notes.json` in the run directory, from which `report` fills the blocks that
 * the run's data cannot. `report` checks the findings, the tools, and the section keys against the run and the
 * template.
 */
export const ReportNotesSchema = z
  .strictObject({
    summary: z.strictObject({
      overallRisk: z.enum(OVERALL_RISKS),
      text: z.string().trim().min(1).describe('The executive summary, in plain language, as Markdown.'),
    }),
    questions: z
      .array(
        z.strictObject({
          id: z.string().regex(/^Q\d{2}$/, 'expected Q followed by two digits'),
          question: z.string().trim().min(1).describe('The unknown, stated once.'),
          findings: z.array(RowIdSchema).min(1).describe('Each final finding whose severity depends on the answer.'),
          effect: z.string().trim().min(1).describe('How the severity of those findings changes with the answer.'),
        }),
      )
      .describe('Each open question; every final finding with a condition appears under one.'),
    ratingRule: z
      .string()
      .trim()
      .min(1)
      .nullable()
      .describe('How a finding that depends on an open question is rated; required when there are questions.'),
    limitations: z.strictObject({
      tools: z
        .array(
          z.strictObject({
            name: z.string().min(1).describe("A tool of the run record's baseline, by its name there."),
            reason: z.string().trim().min(1).nullable().describe('Replaces the recorded reason; null keeps it.'),
            term: z.string().trim().min(1).nullable().describe('The engagement term that excluded the tool.'),
          }),
        )
        .describe('A note on a tool that did not run.'),
      other: z
        .array(
          z.strictObject({
            subject: z.string().trim().min(1),
            reason: z.string().trim().min(1),
            term: z.string().trim().min(1).nullable(),
            ...ClientLimitShape,
          }),
        )
        .describe('A test not run, or another limit on the review; from brief 27, each with its client-facing fields.'),
      recorded: z
        .array(
          z.strictObject({
            limit: z
              .string()
              .regex(/^L\d{2,}$/, 'expected L followed by two or more digits')
              .describe('A limit that the reviewer recorded through `add`, by its ID.'),
            reason: z
              .string()
              .trim()
              .min(1)
              .optional()
              .describe("Replaces the recorded reason, in the client's terms."),
            ...ClientLimitShape,
          }),
        )
        .optional()
        .describe('The client-facing fields of each limit that the reviewer recorded; one per limit, from brief 27.'),
    }),
    themes: ThemesSchema,
    document: DocumentSchema,
    recommendations: z.strictObject({
      first: z.array(z.string().trim().min(1)).describe('What to fix first.'),
      furtherWork: z.array(z.string().trim().min(1)).describe('Further work that would cover what the review did not.'),
    }),
    sections: z
      .array(
        z.strictObject({
          key: SectionKeySchema.describe('The key that the template names in `<!-- report:section {key} -->`.'),
          term: z.string().trim().min(1).describe('The engagement term that requires the item.'),
          text: z.string().trim().min(1).describe('The section, as Markdown.'),
        }),
      )
      .describe('Each item that the engagement requires and that no block provides.'),
  })
  .superRefine((notes, context) => {
    const ids = new Set<string>();
    for (const [index, question] of notes.questions.entries()) {
      if (ids.has(question.id)) {
        context.addIssue({ code: 'custom', path: ['questions', index, 'id'], message: `duplicate ID ${question.id}` });
      }
      ids.add(question.id);
    }
    checkRecordedLimits(notes.limitations.recorded ?? [], context);
    if (notes.questions.length > 0 && notes.ratingRule === null) {
      context.addIssue({ code: 'custom', path: ['ratingRule'], message: 'open questions need a rating rule' });
    }
    const keys = new Set<string>();
    for (const [index, section] of notes.sections.entries()) {
      if (keys.has(section.key)) {
        context.addIssue({ code: 'custom', path: ['sections', index, 'key'], message: `duplicate key ${section.key}` });
      }
      keys.add(section.key);
    }
  });

export type AcceptanceEntry = z.infer<typeof AcceptanceEntrySchema>;

export type Consolidations = z.infer<typeof ConsolidationsSchema>;

export type Dispositions = z.infer<typeof DispositionsSchema>;

export type DocumentFacts = NonNullable<z.infer<typeof DocumentSchema>>;

export type FindingTexts = z.infer<typeof FindingTextsSchema>;

export type FollowUpEntry = z.infer<typeof FollowUpEntrySchema>;

export type ReportNotes = z.infer<typeof ReportNotesSchema>;

// region | Helpers

/** Refuses a finding decided on twice, an `accepted` without a severity, and a `withdrawn` with one. */
function checkAcceptanceEntries(entries: readonly AcceptanceEntry[], context: z.RefinementCtx): void {
  const seen = new Set<string>();
  for (const [index, { finding, decision, severity }] of entries.entries()) {
    if (seen.has(finding)) {
      context.addIssue({ code: 'custom', path: ['acceptances', index, 'finding'], message: `duplicate ${finding}` });
    }
    seen.add(finding);
    if (decision === 'accepted' && severity === undefined) {
      context.addIssue({ code: 'custom', path: ['acceptances', index, 'severity'], message: '`accepted` needs one' });
    }
    if (decision === 'withdrawn' && severity !== undefined) {
      context.addIssue({ code: 'custom', path: ['acceptances', index, 'severity'], message: '`withdrawn` takes none' });
    }
  }
}

/** Refuses a follow-up row answered twice. */
function checkFollowUpEntries(entries: readonly FollowUpEntry[], context: z.RefinementCtx): void {
  const seen = new Set<string>();
  for (const [index, { finding }] of entries.entries()) {
    if (seen.has(finding)) {
      context.addIssue({ code: 'custom', path: ['followUps', index, 'finding'], message: `duplicate ${finding}` });
    }
    seen.add(finding);
  }
}

/** Refuses an attestation named twice. */
function checkReadEntries(entries: readonly string[], context: z.RefinementCtx): void {
  const seen = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (seen.has(entry)) context.addIssue({ code: 'custom', path: ['read', index], message: `duplicate ${entry}` });
    seen.add(entry);
  }
}

/** Refuses a recorded limit named twice. */
function checkRecordedLimits(
  entries: NonNullable<ReportNotes['limitations']['recorded']>,
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const [index, { limit }] of entries.entries()) {
    if (seen.has(limit)) {
      context.addIssue({
        code: 'custom',
        path: ['limitations', 'recorded', index, 'limit'],
        message: `duplicate ${limit}`,
      });
    }
    seen.add(limit);
  }
}

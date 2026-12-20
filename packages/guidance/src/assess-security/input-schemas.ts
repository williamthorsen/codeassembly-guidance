/** The files that the review's agents write into the run directory, and the severity that the helper derives. */
import { z } from 'zod';

export const CONFIDENCES = ['high', 'medium', 'low'] as const;

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

/** A likelihood or impact score on the brief's scale: 1 (low), 2 (medium), or 3 (high). */
export const ScoreSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

const FindingSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/),
  entry: z.string().min(1),
  likelihood: ScoreSchema,
  impact: ScoreSchema,
  condition: z.string().min(1).nullable(),
  file: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive().nullable(),
  flaw: z.string().min(1),
  attackPath: z.string().min(1),
  fix: z.string().min(1),
  confidence: z.enum(CONFIDENCES),
  seenInPassing: z.boolean(),
});

/** A reference to one untraced flow before the merge numbers it: `{report name}#{1-based place in its notTraced}`. */
export const FlowReferenceSchema = z.string().regex(/^[^#\s]+#[1-9]\d*$/);

/** A reference to one finding of one report: `{report name}/{finding ID}`. */
export const FindingReferenceSchema = z.string().regex(/^[^/\s]+\/[A-Za-z0-9][A-Za-z0-9-]*$/);

/** One place in the code: a file and its lines, as a match agent locates a carried flaw in the current code. */
export const PositionSchema = z
  .strictObject({
    file: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive().nullable(),
  })
  .refine(({ startLine, endLine }) => endLine === null || endLine >= startLine, {
    path: ['endLine'],
    error: 'is below startLine',
  });

/** One location of a flaw: a position and the lens findings that report the flaw there, empty for a carried flaw. */
export const LocationSchema = z
  .strictObject({
    file: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive().nullable(),
    sources: z.array(FindingReferenceSchema),
  })
  .refine(({ startLine, endLine }) => endLine === null || endLine >= startLine, {
    path: ['endLine'],
    error: 'is below startLine',
  });

/** Every location of one flaw, the primary location first; absent from a file or record that an older helper wrote. */
export const LocationsSchema = z.array(LocationSchema).min(1);

/** The locations that the client was given for a finding, the primary location first. */
export const ApprovedLocationsSchema = z.array(PositionSchema).min(1);

/** The weakness class that the client was given for a finding: a CWE and its name. */
export const WeaknessSchema = z.strictObject({
  cwe: z.string().regex(/^CWE-\d+$/, 'expected CWE- followed by digits'),
  name: z.string().trim().min(1),
});

/** Returns whether a list of positions starts at the primary position that its holder states. */
export function startsAtPrimary(positions: readonly Position[], primary: Position): boolean {
  const [first] = positions;
  return (
    first !== undefined &&
    first.file === primary.file &&
    first.startLine === primary.startLine &&
    first.endLine === primary.endLine
  );
}

/** What a closing read found about one flow, and the score of each finding that depends on it. */
const ClosureSchema = z.strictObject({
  flow: FlowReferenceSchema.describe('The flow, as the `flows` input names it.'),
  closed: z.boolean().describe('Whether the read followed the flow to its end.'),
  outcome: z.string().min(1).describe('What the read found, in one sentence.'),
  findings: z
    .array(
      z.strictObject({
        finding: FindingReferenceSchema.describe('A finding that the flow names, as the `flows` input names it.'),
        likelihood: ScoreSchema,
        impact: ScoreSchema,
        condition: z.string().min(1).nullable(),
      }),
    )
    .describe('When `closed` is true: the score of each dependent finding in light of the trace. Otherwise empty.'),
});

/** One lens agent's report on one batch of files. */
export const LensReportSchema = z
  .strictObject({
    lens: z.strictObject({
      path: z.string().min(1),
      standard: z.string().min(1),
      edition: z.string().min(1),
      label: z.string().min(1),
    }),
    categories: z.array(z.string().min(1)).nullable(),
    passing: z.array(z.string().min(1)),
    batch: z.string().min(1),
    findings: z.array(FindingSchema),
    entriesWithoutFindings: z.array(z.string().min(1)),
    dismissedLeads: z.array(z.strictObject({ id: z.string().min(1), reason: z.string().min(1) })),
    notTraced: z.array(
      z.strictObject({
        file: z.string().min(1),
        line: z.number().int().positive().nullable(),
        description: z.string().min(1),
        findings: z.array(z.string().min(1)),
        closableByRead: z
          .boolean()
          .describe('Whether reading named files that the agent did not read would let the trace continue to its end.'),
        closingFiles: z
          .array(z.string().min(1))
          .default([])
          .describe(
            'The tree-relative paths of the files whose reading would close the flow: one or more when `closableByRead` is true, and none otherwise.',
          ),
      }),
    ),
    closures: z
      .array(ClosureSchema)
      .optional()
      .describe('In a report whose dispatch named `flows`: the outcome of each flow that the dispatch asked to close.'),
    filesRead: z.array(z.string().min(1)),
    searchHitsOnly: z.array(z.string().min(1)),
  })
  .superRefine((report, context) => {
    const ids = new Set<string>();
    for (const [index, finding] of report.findings.entries()) {
      if (ids.has(finding.id)) {
        context.addIssue({ code: 'custom', path: ['findings', index, 'id'], message: `duplicate ID ${finding.id}` });
      }
      ids.add(finding.id);
      if (finding.endLine !== null && finding.endLine < finding.startLine) {
        context.addIssue({ code: 'custom', path: ['findings', index, 'endLine'], message: 'is below startLine' });
      }
    }
    for (const [index, flow] of report.notTraced.entries()) {
      if (!flow.closableByRead && flow.closingFiles.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['notTraced', index, 'closingFiles'],
          message: 'a flow that a read cannot close has no closing files',
        });
      }
      for (const id of flow.findings) {
        if (ids.has(id)) continue;
        context.addIssue({
          code: 'custom',
          path: ['notTraced', index, 'findings'],
          message: `no finding has ID ${id}`,
        });
      }
    }
    const closedFlows = new Set<string>();
    const closures = report.closures ?? [];
    for (const [index, closure] of closures.entries()) {
      if (closedFlows.has(closure.flow)) {
        context.addIssue({
          code: 'custom',
          path: ['closures', index, 'flow'],
          message: `duplicate flow ${closure.flow}`,
        });
      }
      closedFlows.add(closure.flow);
      if (!closure.closed && closure.findings.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['closures', index, 'findings'],
          message: 'a flow that the read did not close restates no finding',
        });
      }
    }
  });

/** The refuter's verdict on each merged item. */
export const RefutationSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      item: z.string().regex(/^M\d{2,}$/),
      verdict: z.enum(['upheld', 'disputed']),
      argument: z.string().min(1).describe('The argument against the finding, in one clause.'),
      fromMemory: z.boolean(),
      likelihood: ScoreSchema,
      impact: ScoreSchema,
      condition: z.string().min(1).nullable(),
    }),
  ),
});

export const QUEUE_DISPOSITIONS = ['confirmed', 'rejected', 'changed', 'consolidated'] as const;

/** A queue row's ID: a merged item, an untraced flow, sensitive code, a coverage group, or a saved scanner result. */
export const RowIdSchema = z
  .string()
  .regex(/^(?:[MUCG]\d{2,}|[a-z][a-z-]*-\d{2,})$/)
  .describe('The ID of a row of queue.json.');

/** The ID of a finding row, the only row type whose IDs start with `M`. */
export const FINDING_ROW_ID = /^M\d{2,}$/;

/** The finding rows that absorb a consolidated finding. */
const IntoSchema = z
  .array(RowIdSchema.regex(FINDING_ROW_ID, 'a consolidation names finding rows'))
  .min(1)
  .optional()
  .describe('Required by `consolidated` alone: each finding row that absorbs this finding.');

/**
 * One entry of the recommendations or the dispositions: a row's disposition, its reason, a changed severity, and the
 * findings that absorb a consolidated one.
 */
export const QueueEntrySchema = z.strictObject({
  row: RowIdSchema,
  disposition: z
    .enum(QUEUE_DISPOSITIONS)
    .describe(
      '`changed` and `consolidated` apply to a finding row only: `changed` changes its severity to likelihood × impact, and `consolidated` joins it to the findings that `into` names.',
    ),
  likelihood: ScoreSchema.optional(),
  impact: ScoreSchema.optional(),
  condition: z.string().min(1).nullable().optional(),
  into: IntoSchema,
  reason: z.string().trim().min(1),
});

/** The ID of a sensitive-code row, the only row type whose IDs start with `C`. */
export const SENSITIVE_ROW_ID = /^C\d{2,}$/;

/** The run's note on a sensitive-code row: what the lenses found in its files. */
export const ReadingNoteSchema = z.strictObject({
  row: RowIdSchema.regex(SENSITIVE_ROW_ID, 'a reading note names a sensitive-code row'),
  note: z.string().trim().min(1),
});

/**
 * The run's recommended disposition of each queue row and its reading note on each sensitive-code row,
 * `recommendations.json` in the run directory.
 */
export const RecommendationsSchema = z
  .strictObject({
    items: z.array(QueueEntrySchema),
    reading: z.array(ReadingNoteSchema).optional(),
  })
  .superRefine((file, context) => {
    checkEntries(file.items, context);
    checkSensitiveEntries(file.items, context);
    checkReadingNotes(file.reading ?? [], context);
  });

/** A challenger's verdict on one finding row's recommendation, with the disposition and severity it would set. */
export const ChallengeItemSchema = z.strictObject({
  row: RowIdSchema.regex(/^M\d{2,}$/, 'a challenge names a finding row'),
  verdict: z.enum(['agree', 'disagree']),
  disposition: z
    .enum(QUEUE_DISPOSITIONS)
    .optional()
    .describe(
      'Required on `disagree`, absent on `agree`; `changed` adds likelihood and impact, `consolidated` adds `into`.',
    ),
  likelihood: ScoreSchema.optional(),
  impact: ScoreSchema.optional(),
  condition: z.string().min(1).nullable().optional(),
  into: IntoSchema,
  argument: z.string().trim().min(1).describe('The argument against the recommendation, in one or two sentences.'),
  evidence: z
    .array(z.string().regex(/^[^\s:][^:]*:\d+(?:-\d+)?$/, 'expected file:line or file:start-end'))
    .min(1)
    .describe('Each tree-relative location that the challenger read, as `file:line` or `file:start-end`.'),
});

/** One challenger's verdicts on its batch's finding rows, `challenges/challenge-{nn}.json` in the run directory. */
export const ChallengeSchema = z
  .strictObject({
    items: z.array(ChallengeItemSchema),
  })
  .superRefine((file, context) => {
    const rows = new Set<string>();
    for (const [index, item] of file.items.entries()) {
      if (rows.has(item.row)) {
        context.addIssue({ code: 'custom', path: ['items', index, 'row'], message: `duplicate row ${item.row}` });
      }
      rows.add(item.row);
      const issue = findChallengeSeverityIssue(item) ?? findConsolidationIssue(item);
      if (issue !== undefined) context.addIssue({ code: 'custom', path: ['items', index], message: issue });
    }
  });

/** The fields of a guide that list line ranges. */
const GUIDE_RANGE_KEYS = ['decisions', 'reliedOnBy'] as const;

/** A line range of one file, both ends inclusive. */
const LineRangeShape = {
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
};

/** What one sensitive file does and where it makes its security decisions, without a judgment of the file. */
export const GuideSchema = z.strictObject({
  purpose: z.string().trim().min(1).describe('What the file does, in one sentence.'),
  decisions: z
    .array(z.strictObject({ ...LineRangeShape, why: z.string().trim().min(1) }))
    .describe('Each line range that makes a security decision, with one line on why.'),
  reliedOnBy: z
    .array(
      z.strictObject({
        ...LineRangeShape,
        check: z.string().trim().min(1),
        items: z.array(z.string().regex(/^M\d{2,}$/)).min(1),
      }),
    )
    .describe('Each check in the file on which findings located in other files rely, with those findings.'),
});

/** One reading-guide agent's guides to its batch's files, `reading-guides/guide-{nn}.json` in the run directory. */
export const ReadingGuideSchema = z
  .strictObject({
    files: z.array(GuideSchema.extend({ file: z.string().min(1) })),
  })
  .superRefine((guide, context) => {
    const files = new Set<string>();
    for (const [index, entry] of guide.files.entries()) {
      if (files.has(entry.file)) {
        context.addIssue({ code: 'custom', path: ['files', index, 'file'], message: `duplicate file ${entry.file}` });
      }
      files.add(entry.file);
      for (const key of GUIDE_RANGE_KEYS) {
        const ranges = entry[key];
        for (const [rangeIndex, range] of ranges.entries()) {
          if (range.endLine < range.startLine) {
            context.addIssue({
              code: 'custom',
              path: ['files', index, key, rangeIndex, 'endLine'],
              message: 'is below startLine',
            });
          }
        }
      }
    }
  });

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
        weakness: WeaknessSchema.optional().describe('The weakness that the client was given for the finding.'),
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

/** A kebab-case key, which names a report-notes section and the template directive that places it. */
const SectionKeySchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case key');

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
          }),
        )
        .describe('A test not run, or another limit on the review.'),
    }),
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

/** The schema of each kind of file that the review's agents and the reviewer write. */
export const INPUT_KINDS = {
  challenge: ChallengeSchema,
  consolidations: ConsolidationsSchema,
  dispositions: DispositionsSchema,
  'finding-texts': FindingTextsSchema,
  'lens-report': LensReportSchema,
  'reading-guide': ReadingGuideSchema,
  recommendations: RecommendationsSchema,
  refutation: RefutationSchema,
  'report-notes': ReportNotesSchema,
} as const;

export type AcceptanceEntry = z.infer<typeof AcceptanceEntrySchema>;
export type Challenge = z.infer<typeof ChallengeSchema>;
export type ChallengeItem = z.infer<typeof ChallengeItemSchema>;
export type Closure = z.infer<typeof ClosureSchema>;
export type Confidence = (typeof CONFIDENCES)[number];
export type Consolidations = z.infer<typeof ConsolidationsSchema>;
export type Dispositions = z.infer<typeof DispositionsSchema>;
export type FindingTexts = z.infer<typeof FindingTextsSchema>;
export type FollowUpEntry = z.infer<typeof FollowUpEntrySchema>;
export type Guide = z.infer<typeof GuideSchema>;
export type LensFinding = z.infer<typeof FindingSchema>;
export type LensReport = z.infer<typeof LensReportSchema>;
export type NotTracedFlow = LensReport['notTraced'][number];
export type QueueDisposition = (typeof QUEUE_DISPOSITIONS)[number];
export type QueueEntry = z.infer<typeof QueueEntrySchema>;
export type ReadingGuide = z.infer<typeof ReadingGuideSchema>;
export type ReadingNote = z.infer<typeof ReadingNoteSchema>;
export type Recommendations = z.infer<typeof RecommendationsSchema>;
export type Refutation = z.infer<typeof RefutationSchema>;
export type ReportNotes = z.infer<typeof ReportNotesSchema>;
export type Score = z.infer<typeof ScoreSchema>;
export type Severity = (typeof SEVERITIES)[number];
export type Weakness = z.infer<typeof WeaknessSchema>;
export type Location = z.infer<typeof LocationSchema>;
export type Position = z.infer<typeof PositionSchema>;

/**
 * Returns why a challenge item's verdict, disposition, and severity disagree, or undefined: An `agree` takes no
 * disposition or severity, a `disagree` needs a disposition, and only `changed` takes one, with likelihood and impact.
 */
export function findChallengeSeverityIssue(item: Omit<ChallengeItem, 'row'>): string | undefined {
  const hasAnySeverity = item.likelihood !== undefined || item.impact !== undefined || item.condition !== undefined;
  if (item.verdict === 'agree') {
    return item.disposition !== undefined || hasAnySeverity ? '`agree` takes no disposition or severity' : undefined;
  }
  if (item.disposition === undefined) return '`disagree` needs a disposition';
  const hasSeverity = item.likelihood !== undefined && item.impact !== undefined;
  if (item.disposition === 'changed' && !hasSeverity) return '`changed` needs likelihood and impact';
  if (item.disposition !== 'changed' && hasAnySeverity) return 'only `changed` takes a severity';
  return undefined;
}

/**
 * Returns why an entry's or a challenge item's `into` disagrees with its disposition, or undefined: `consolidated`
 * needs `into`, which names neither its own row nor one row twice, and every other disposition takes none.
 */
export function findConsolidationIssue(entry: {
  row?: string;
  disposition?: QueueDisposition | undefined;
  into?: readonly string[] | undefined;
}): string | undefined {
  const { row, disposition, into } = entry;
  if (disposition !== 'consolidated') return into === undefined ? undefined : 'only `consolidated` takes `into`';
  if (into === undefined) return '`consolidated` needs `into`';
  if (row !== undefined && into.includes(row)) return `${row} cannot be consolidated into itself`;
  if (new Set(into).size !== into.length) return '`into` names a row twice';
  return undefined;
}

/** Returns why an entry's disposition and severity disagree, or undefined: Only `changed` takes a full severity. */
export function findEntrySeverityIssue(entry: Omit<QueueEntry, 'row'>): string | undefined {
  if (entry.disposition === 'changed') {
    return entry.likelihood === undefined || entry.impact === undefined
      ? '`changed` needs likelihood and impact'
      : undefined;
  }
  const hasAnySeverity = entry.likelihood !== undefined || entry.impact !== undefined || entry.condition !== undefined;
  return hasAnySeverity ? 'only `changed` takes a severity' : undefined;
}

/** Returns the severity of likelihood × impact on the brief's scale. */
export function severityOf(likelihood: Score, impact: Score): Severity {
  const product = likelihood * impact;
  if (product === 9) return 'critical';
  if (product === 6) return 'high';
  if (product >= 3) return 'medium';
  return 'low';
}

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

/** Refuses a row named twice, and a severity that disagrees with its disposition. */
function checkEntries(entries: readonly QueueEntry[], context: z.RefinementCtx): void {
  const rows = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (rows.has(entry.row)) {
      context.addIssue({ code: 'custom', path: ['items', index, 'row'], message: `duplicate row ${entry.row}` });
    }
    rows.add(entry.row);
    const issue = findEntrySeverityIssue(entry) ?? findConsolidationIssue(entry);
    if (issue !== undefined) context.addIssue({ code: 'custom', path: ['items', index], message: issue });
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

/** Refuses a reading note for a row named twice. */
function checkReadingNotes(notes: readonly ReadingNote[], context: z.RefinementCtx): void {
  const rows = new Set<string>();
  for (const [index, note] of notes.entries()) {
    if (rows.has(note.row)) {
      context.addIssue({ code: 'custom', path: ['reading', index, 'row'], message: `duplicate row ${note.row}` });
    }
    rows.add(note.row);
  }
}

/** Refuses a recommended disposition of a sensitive-code row, whose reading only the reviewer attests. */
function checkSensitiveEntries(entries: readonly QueueEntry[], context: z.RefinementCtx): void {
  for (const [index, entry] of entries.entries()) {
    if (SENSITIVE_ROW_ID.test(entry.row)) {
      context.addIssue({
        code: 'custom',
        path: ['items', index, 'row'],
        message: `${entry.row} is sensitive code, whose reading only the reviewer attests; give it a reading note instead`,
      });
    }
  }
}

// endregion | Helpers

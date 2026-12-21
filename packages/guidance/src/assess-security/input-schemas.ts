/**
 * The lens reports and the refutation that the review's agents write, their locations, and the severity that the helper
 * derives.
 */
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

export type Closure = z.infer<typeof ClosureSchema>;
export type Confidence = (typeof CONFIDENCES)[number];

export type LensFinding = z.infer<typeof FindingSchema>;
export type LensReport = z.infer<typeof LensReportSchema>;
export type NotTracedFlow = LensReport['notTraced'][number];

export type Refutation = z.infer<typeof RefutationSchema>;

export type Score = z.infer<typeof ScoreSchema>;
export type Severity = (typeof SEVERITIES)[number];
export type Weakness = z.infer<typeof WeaknessSchema>;
export type Location = z.infer<typeof LocationSchema>;
export type Position = z.infer<typeof PositionSchema>;

/** Returns the severity of likelihood × impact on the brief's scale. */
export function severityOf(likelihood: Score, impact: Score): Severity {
  const product = likelihood * impact;
  if (product === 9) return 'critical';
  if (product === 6) return 'high';
  if (product >= 3) return 'medium';
  return 'low';
}

// endregion | Helpers

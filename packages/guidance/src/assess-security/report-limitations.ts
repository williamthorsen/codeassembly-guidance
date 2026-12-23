/** The limits of the review that the report states: the run's own and the reviewer's, with their origin. */
import type { RecordedLimit } from './merge-schemas.ts';
import { endSentence, renderList, renderTableOrNone } from './report-format.ts';
import type { ReportNotes } from './report-input-schemas.ts';
import type { ToolRecord, ToolStatus } from './schemas.ts';

/**
 * Builds the report's limitations: each baseline tool that did not run, the report notes' limits and then the
 * reviewer's, and each question for the client that the reviewer recorded with a limit.
 */
export function buildLimitations(
  tools: readonly ToolRecord[],
  notes: ReportNotes,
  limits: readonly RecordedLimit[],
): ReportLimitations {
  return {
    tools: buildToolLimitations(tools, notes),
    other: buildOtherLimitations(notes, limits),
    clientQuestions: limits.flatMap(({ id, subject, question }) =>
      question === undefined ? [] : { limit: id, subject, question },
    ),
  };
}

/** Formats where a limit came from: the run, or the reviewer who recorded it and the row whose reading raised it. */
export function formatLimitOrigin(origin: LimitOrigin): string {
  if (origin.kind === 'run') return 'the run';
  return origin.row === null
    ? `the reviewer, ${origin.reviewer}`
    : `the reviewer, ${origin.reviewer}, reading ${origin.row}`;
}

/** Where a limit of the review came from: the run's report notes, or the reviewer at stage 5, with the row or not. */
export type LimitOrigin = { kind: 'run' } | { kind: 'reviewer'; reviewer: string; row: string | null };

/**
 * Renders the limits as one block, or, once a limit states its area, one block per area, under the area's name, in
 * order of first appearance.
 */
export function renderGroupedLimits(
  limits: ReadonlyArray<{ area: string | undefined; limit: RenderedLimit }>,
  condensed: boolean,
): string[] {
  if (limits.every(({ area }) => area === undefined)) {
    return [
      renderLimits(
        limits.map(({ limit }) => limit),
        'Test or limit',
        condensed,
      ),
    ];
  }
  const groups = Map.groupBy(limits, ({ area }) => area ?? 'Other');
  return groups
    .entries()
    .flatMap(([area, members]) => [
      `*${area}*:`,
      renderLimits(
        members.map(({ limit }) => limit),
        'Limit',
        condensed,
      ),
    ])
    .toArray();
}

/**
 * Renders limits as a table of subject, reason, and engagement term, with the findings that depend on them and who
 * can answer them once a limit states who can, and with their origin when they have one; condensed, as one line each.
 */
export function renderLimits(limits: readonly RenderedLimit[], header: string, condensed: boolean): string {
  const hasOrigin = limits.some(({ origin }) => origin !== undefined);
  const isClientFacing = limits.some(({ answeredBy }) => answeredBy !== undefined);
  if (!condensed) {
    return renderTableOrNone(
      [
        header,
        'Reason',
        ...(isClientFacing ? ['Findings that depend on it', 'Who can answer it'] : []),
        'Engagement term',
        ...(hasOrigin ? ['Origin'] : []),
      ],
      limits.map(({ subject, reason, findings, answeredBy, term, origin }) => [
        subject,
        reason,
        ...(isClientFacing ? [findings?.join(', ') || '—', answeredBy ?? '—'] : []),
        term ?? '—',
        ...(hasOrigin ? [origin ?? '—'] : []),
      ]),
    );
  }
  return renderList(
    limits.map(({ subject, reason, findings = [], answeredBy, term, origin }) => {
      const dependent = findings.length === 0 ? '' : ` Depends on: ${findings.join(', ')}.`;
      const answerer = answeredBy === undefined ? '' : ` Answered by: ${endSentence(answeredBy)}`;
      const cited = term === null ? '' : ` Engagement term: ${endSentence(term)}`;
      const from = origin === undefined ? '' : ` Origin: ${endSentence(origin)}`;
      return `${subject}: ${endSentence(reason)}${dependent}${answerer}${cited}${from}`;
    }),
  );
}

/** A limit as `renderLimits` states it, with its origin formatted. */
export interface RenderedLimit {
  subject: string;
  reason: string;
  term: string | null;
  findings?: string[] | undefined;
  answeredBy?: string | undefined;
  origin?: string | undefined;
}

/**
 * A limit of the review as the report states it: a test not run or another limit, with its origin, and, from brief 27,
 * the area by which the report groups it, the findings that depend on it, and who can answer it.
 */
export interface ReportLimit {
  /** The limit's ID, which a limit from the report notes does not have. */
  id: string | null;
  subject: string;
  reason: string;
  term: string | null;
  origin: LimitOrigin;
  area?: string | undefined;
  findings?: string[] | undefined;
  answeredBy?: string | undefined;
}

/** The report's limitations: the tools that did not run, the other limits, and the questions for the client. */
export interface ReportLimitations {
  tools: Array<{ name: string; status: ToolStatus; reason: string | null; term: string | null }>;
  other: ReportLimit[];
  /** Each question for the client that the reviewer recorded with a limit, by the limit's ID. */
  clientQuestions: Array<{ limit: string; subject: string; question: string }>;
}

// region | Helpers

/**
 * Lists the report notes' limits, from the run, then each limit that the reviewer recorded, from the reviewer, with
 * the client-facing fields and the reason that the notes state for it.
 */
function buildOtherLimitations(notes: ReportNotes, limits: readonly RecordedLimit[]): ReportLimit[] {
  const entryOf = new Map((notes.limitations.recorded ?? []).map((entry) => [entry.limit, entry]));
  return [
    ...notes.limitations.other.map((limit): ReportLimit => ({ id: null, ...limit, origin: { kind: 'run' } })),
    ...limits.map(({ id, subject, reason, reviewer, row }): ReportLimit => {
      const { limit: _limit, reason: stated, ...client } = entryOf.get(id) ?? {};
      return {
        id,
        subject,
        reason: stated ?? reason,
        term: null,
        origin: { kind: 'reviewer', reviewer, row: row ?? null },
        ...client,
      };
    }),
  ];
}

/** Lists each baseline tool that did not run, with the notes' reason when it sets one, and the term. */
function buildToolLimitations(tools: readonly ToolRecord[], notes: ReportNotes): ReportLimitations['tools'] {
  const noteOf = new Map(notes.limitations.tools.map((note) => [note.name, note]));
  return tools
    .filter(({ status }) => status !== 'ran')
    .map(({ name, status, reason }) => {
      const note = noteOf.get(name);
      return { name, status, reason: note?.reason ?? reason, term: note?.term ?? null };
    });
}

// endregion | Helpers

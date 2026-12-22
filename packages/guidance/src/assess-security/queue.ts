/** The stage 5 review queue: its rows, one type per human-review trigger. */
import path from 'node:path';

import type { ChainRun } from './chain-status.ts';
import { checkChallengeCoverage } from './challenge-input.ts';
import { CommandError } from './command-error.ts';
import { buildFollowUpRows } from './follow-up-rows.ts';
import { type Refutation, type Severity, severityOf } from './input-schemas.ts';
import type { LensFile } from './lens-file.ts';
import type { NamedLensReport } from './lens-reports.ts';
import { listLocations } from './locations.ts';
import type { MergedFile, MergedItem, RecordedLimit } from './merge-schemas.ts';
import { buildCategories } from './queue-categories.ts';
import type { ChallengeItem, Guide, QueueEntry, ReadingNote, Recommendations } from './queue-input-schemas.ts';
import type { QueueFile, QueueRow, RulingReason } from './queue-schemas.ts';
import { listSealGaps } from './records-seal.ts';
import type { RunRecord } from './run-record-schemas.ts';
import {
  type CoverageRecord,
  type ExportRecord,
  FINDING_TEXT_BRIEF_VERSION,
  type Purpose,
  type ReadingDepth,
  type ScanResult,
} from './schemas.ts';

/** Everything from which `buildQueue` derives the rows. */
export interface QueueInputs {
  briefVersion: RunRecord['briefVersion'];
  merged: MergedFile;
  refutation: Refutation;
  results: readonly ScanResult[];
  coverage: CoverageRecord;
  exported: ExportRecord;
  purpose: Purpose;
  readingDepth: QueueFile['readingDepth'];
  reports: readonly NamedLensReport[];
  sensitive: readonly string[];
  unreadReasons: ReadonlyMap<string, string>;
  recommendations: Recommendations | undefined;
  /**
   * Every challenger's items, and the rows of every recorded batch, once the run has reached the challenge step, and
   * undefined before it.
   */
  challenges: { items: readonly ChallengeItem[]; batchedRows: ReadonlySet<string> } | undefined;
  /** Each sensitive file's reading guide once the run has reached the reading-guide step, and undefined before it. */
  guides: ReadonlyMap<string, Guide> | undefined;
  /** In a retest, each item's earlier findings, as `match` linked or carried them, by item ID. */
  matches: ReadonlyMap<string, EarlierMatch[]>;
  /** The chain whose head is the run, in a run that writes records, and undefined in one that does not. */
  chain: readonly ChainRun[] | undefined;
  /** Each limit of the review that the reviewer recorded through `add`. */
  limits: readonly RecordedLimit[];
  /** Each lens file that `listCategoryLenses` names, parsed, keyed by the path that its sources record. */
  lenses: ReadonlyMap<string, LensFile>;
}

/** An earlier finding that `match` linked to a finding row's item or carried into it. */
export type EarlierMatch = Extract<QueueRow, { type: 'finding' }>['earlier'][number];

/**
 * Builds the queue: every merged item, with its challenge, whether it needs a ruling, and in a retest its earlier
 * findings, in a retest each earlier finding that the reviewer follows up, every dismissed scanner result, every
 * untraced flow, each `--sensitive` path with each of its files' reading guide, and, in a run that queues unread
 * files, each group of them, with the run's recommendation for each row, or its reading note for a sensitive-code
 * row, and each limit that the reviewer recorded. Once the run's records contain a ruling or a follow-up, it lists what
 * the run lacks before its seal. It also records the reviewed repository, the export's scope, and each category that a
 * merged item's labels name.
 */
export function buildQueue(inputs: QueueInputs): QueueFile {
  const findingRows = buildFindingRows(inputs.merged, inputs.refutation, inputs.matches);
  const entries = inputs.recommendations?.items ?? [];
  const recommendationOf = new Map(entries.map(({ row, ...entry }) => [row, entry]));
  const rows: QueueRow[] = [
    ...findingRows,
    ...(inputs.chain === undefined
      ? []
      : buildFollowUpRows({ chain: inputs.chain, items: inputs.merged.items, recommendationOf })),
    ...inputs.results
      .filter((result) => result.disposition === 'dismissed')
      .map((result): QueueRow => ({
        type: 'dismissed-lead',
        id: result.id,
        tool: result.tool,
        rule: result.rule,
        reference: result.reference,
        file: result.file,
        startLine: result.startLine,
        reason: result.reason ?? 'not recorded',
        recommendation: null,
      })),
    ...inputs.merged.untraced.map((flow): QueueRow => ({
      type: 'untraced-flow',
      id: flow.id,
      flow,
      recommendation: null,
    })),
    ...inputs.sensitive.map((sensitivePath, index) => buildSensitiveRow(sensitivePath, index, inputs)),
    ...(queuesUnreadFiles(inputs.purpose, inputs.readingDepth?.depth)
      ? buildCoverageRows(inputs.coverage, inputs.unreadReasons)
      : []),
  ];
  checkEntries(entries, rows, 'recommendations.json');
  const notes = inputs.recommendations?.reading ?? [];
  checkReadingRows(notes, rows);
  const challengeOf = readChallenges(inputs.challenges, rows);
  const noteOf = new Map(notes.map(({ row, note }) => [row, note]));
  return {
    commit: inputs.exported.commit,
    briefVersion: inputs.briefVersion,
    purpose: inputs.purpose,
    ...(inputs.readingDepth !== undefined && { readingDepth: inputs.readingDepth }),
    repository: inputs.exported.repository ?? path.basename(inputs.exported.root),
    scope: inputs.exported.scope,
    categories: buildCategories(inputs.merged, inputs.reports, inputs.lenses),
    rows: rows.map((row): QueueRow => {
      if (row.type === 'sensitive-code') {
        const byFile = row.byFile?.map((entry) => ({ ...entry, guide: inputs.guides?.get(entry.file) ?? null }));
        return { ...row, byFile, reading: noteOf.get(row.id) ?? null };
      }
      if (row.type === 'follow-up') return row;
      const recommendation = recommendationOf.get(row.id) ?? null;
      if (row.type !== 'finding') return { ...row, recommendation };
      const challenge = challengeOf?.get(row.id) ?? null;
      return { ...row, recommendation, challenge, ruling: decideRuling(row.item, recommendation, challenge) };
    }),
    ...(inputs.limits.length > 0 && { limits: [...inputs.limits] }),
    ...(inputs.chain !== undefined && { gaps: listDraftGaps(inputs.chain, inputs.briefVersion) }),
  };
}

/**
 * Refuses an entry for a row that the queue does not contain or for a follow-up row, `changed` or `consolidated` on a
 * row that is not a finding, and a consolidation that the queue cannot honor: into a row that it does not contain, into
 * a row that the same file consolidates or rejects, or, in a retest, of a row whose observation a follow-up row links.
 */
export function checkEntries(entries: readonly QueueEntry[], rows: readonly QueueRow[], file: string): void {
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  const entryOf = new Map(entries.map((entry) => [entry.row, entry]));
  const linked = new Map(
    rows.flatMap((row) =>
      row.type === 'follow-up' && row.link !== null && row.link.row !== null ? [[row.link.row, row.id] as const] : [],
    ),
  );
  for (const entry of entries) {
    const row = rowOf.get(entry.row);
    if (row === undefined) throw new CommandError('invalid-input', `${file}: the queue has no row ${entry.row}`);
    if (row.type === 'follow-up') {
      throw new CommandError('invalid-input', `${file}: ${entry.row} is a follow-up row, which takes a follow-up`);
    }
    if (entry.disposition === 'changed' && row.type !== 'finding') {
      throw new CommandError('invalid-input', `${file}: ${entry.row} is not a finding, so it cannot be changed`);
    }
    if (entry.disposition === 'consolidated') checkConsolidation(entry, row, { rowOf, entryOf, linked, file });
  }
}

/**
 * Decides whether a finding needs the reviewer's ruling: when a lens or a `changed` recommendation scores it high or
 * critical, when it has no recommendation, and when its challenger disagrees. A recommendation that rejects or lowers a
 * high finding therefore still needs a ruling.
 */
export function decideRuling(
  item: MergedItem,
  recommendation: Omit<QueueEntry, 'row'> | null,
  challenge: Omit<ChallengeItem, 'row'> | null,
): { needed: boolean; reasons: RulingReason[] } {
  const reasons: RulingReason[] = [];
  if (listSeverities(item, recommendation).some((severity) => severity === 'critical' || severity === 'high'))
    reasons.push('severity');
  if (recommendation === null) reasons.push('no-recommendation');
  if (challenge?.verdict === 'disagree') reasons.push('challenged');
  return { needed: reasons.length > 0, reasons };
}

/** Returns whether an exported file is the path or lies under it; `.` covers every file. */
export function isUnder(file: string, sensitivePath: string): boolean {
  return sensitivePath === '.' || file === sensitivePath || file.startsWith(`${sensitivePath}/`);
}

/** Lists a finding's severities: each lens's, and a `changed` recommendation's. */
export function listSeverities(item: MergedItem, recommendation: Omit<QueueEntry, 'row'> | null): Severity[] {
  const severities = item.severities.map((scored) => scored.severity);
  if (
    recommendation?.disposition === 'changed' &&
    recommendation.likelihood !== undefined &&
    recommendation.impact !== undefined
  ) {
    severities.push(severityOf(recommendation.likelihood, recommendation.impact));
  }
  return severities;
}

/**
 * Returns whether a run sends its unread files to the queue as coverage rows: a rehearsal, and a review at a
 * risk-based reading depth. A review at full depth needs complete coverage instead.
 */
export function queuesUnreadFiles(purpose: Purpose, depth: ReadingDepth | undefined): boolean {
  return purpose === 'rehearsal' || depth === 'risk-based';
}

/**
 * Splits a lens report's name into its stem and the batch number that ends it, as `{lens slug}-{nn}` names a report;
 * a name without one has a null batch.
 */
export function splitReportName(name: string): { stem: string; batch: number | null } {
  const match = /^(?<stem>.+)-(?<batch>\d+)$/.exec(name);
  if (match?.groups?.['stem'] === undefined || match.groups['batch'] === undefined) return { stem: name, batch: null };
  return { stem: match.groups['stem'], batch: Number(match.groups['batch']) };
}

// region | Helpers

/** Builds a coverage row per group of unread files, numbered `G01`… in the coverage record's order. */
function buildCoverageRows(coverage: CoverageRecord, unreadReasons: ReadonlyMap<string, string>): QueueRow[] {
  return coverage.groups.map(({ directory, files }, index) => ({
    type: 'coverage',
    id: `G${pad(index + 1)}`,
    directory,
    files,
    reason: unreadReasons.get(directory) ?? 'not recorded',
    recommendation: null,
  }));
}

/**
 * Builds a finding row per merged item, each with the refuter's verdict and its earlier findings; the refutation must
 * cover each item once.
 */
function buildFindingRows(
  merged: MergedFile,
  refutation: Refutation,
  matches: ReadonlyMap<string, EarlierMatch[]>,
): QueueRow[] {
  const verdictOf = new Map<string, Refutation['items'][number]>();
  const ids = new Set(merged.items.map((item) => item.id));
  for (const verdict of refutation.items) {
    if (!ids.has(verdict.item))
      throw new CommandError('invalid-input', `refutation.json: no merged item has ID ${verdict.item}`);
    if (verdictOf.has(verdict.item))
      throw new CommandError('invalid-input', `refutation.json: ${verdict.item} appears more than once`);
    verdictOf.set(verdict.item, verdict);
  }
  const missing = merged.items.filter((item) => !verdictOf.has(item.id)).map((item) => item.id);
  if (missing.length > 0) {
    throw new CommandError('invalid-input', `refutation.json does not cover ${missing.join(', ')}`);
  }
  return merged.items.flatMap((item): QueueRow[] => {
    const found = verdictOf.get(item.id);
    if (found === undefined) return [];
    const { verdict, argument, fromMemory, likelihood, impact, condition } = found;
    const row: QueueRow = {
      type: 'finding',
      id: item.id,
      item,
      refutation: {
        verdict,
        argument,
        fromMemory,
        severity: { likelihood, impact, severity: severityOf(likelihood, impact), condition },
      },
      recommendation: null,
      earlier: matches.get(item.id) ?? [],
    };
    return [row];
  });
}

/** Builds the sensitive-code row of one path: the exported files under it, the items there, and who read them. */
function buildSensitiveRow(sensitivePath: string, index: number, inputs: QueueInputs): QueueRow {
  const files = inputs.exported.files.filter((file) => isUnder(file, sensitivePath));
  const fileSet = new Set(files);
  return {
    type: 'sensitive-code',
    id: `C${pad(index + 1)}`,
    path: sensitivePath,
    files,
    items: inputs.merged.items.filter((item) => hasLocationIn(item, fileSet)).map((item) => item.id),
    reports: inputs.reports
      .filter(({ report }) => report.filesRead.some((file) => fileSet.has(file)))
      .map(({ name }) => name),
    byFile: files.map((file) => ({
      file,
      items: inputs.merged.items.filter((item) => hasLocationIn(item, new Set([file]))).map((item) => item.id),
      reports: inputs.reports.filter(({ report }) => report.filesRead.includes(file)).map(({ name }) => name),
      readers: inputs.reports
        .filter(({ report }) => report.filesRead.includes(file))
        .map(({ name, report }) => ({ label: report.lens.label, batch: splitReportName(name).batch })),
    })),
    reading: null,
    recommendation: null,
  };
}

/** Returns whether one of the item's locations is in one of the files. */
function hasLocationIn(item: MergedItem, files: ReadonlySet<string>): boolean {
  return listLocations(item).some((location) => files.has(location.file));
}

/** Refuses a reading note for a row that the queue does not contain. */
function checkReadingRows(notes: readonly ReadingNote[], rows: readonly QueueRow[]): void {
  const ids = new Set(rows.map((row) => row.id));
  for (const { row } of notes) {
    if (!ids.has(row)) throw new CommandError('invalid-input', `recommendations.json: the queue has no row ${row}`);
  }
}

/**
 * Returns what the chain's head lacks before its seal, the finding texts included in a run begun under the brief that
 * introduced them, or null while its records contain no ruling or follow-up.
 */
function listDraftGaps(chain: readonly ChainRun[], briefVersion: number): QueueFile['gaps'] {
  const head = chain.at(-1);
  if (head === undefined || (head.index.rulings.size === 0 && head.index.followUps.size === 0)) return null;
  return listSealGaps(chain, { requireTexts: briefVersion >= FINDING_TEXT_BRIEF_VERSION });
}

/**
 * Refuses a consolidation of a row that is not a finding, into a row that the queue does not contain or that the same
 * file consolidates or rejects, and of a row whose observation a follow-up row links.
 */
function checkConsolidation(
  entry: QueueEntry,
  row: QueueRow,
  context: {
    rowOf: ReadonlyMap<string, QueueRow>;
    entryOf: ReadonlyMap<string, QueueEntry>;
    linked: ReadonlyMap<string, string>;
    file: string;
  },
): void {
  const { rowOf, entryOf, linked, file } = context;
  function refuse(message: string): never {
    throw new CommandError('invalid-input', `${file}: ${message}`);
  }
  if (row.type !== 'finding') refuse(`${entry.row} is not a finding, so it cannot be consolidated`);
  const finding = linked.get(entry.row);
  if (finding !== undefined) {
    refuse(
      `${entry.row} reports earlier finding ${finding}, so it cannot be consolidated; name the absorbing row as the follow-up's \`observation\`, or follow up ${finding} as \`duplicate-of\``,
    );
  }
  const targets = entry.into ?? [];
  for (const target of targets) {
    if (rowOf.get(target)?.type !== 'finding')
      refuse(`${entry.row} is consolidated into ${target}, which the queue has no finding row for`);
    const disposition = entryOf.get(target)?.disposition;
    if (disposition === 'consolidated' || disposition === 'rejected') {
      refuse(`${entry.row} is consolidated into ${target}, which is itself ${disposition}`);
    }
  }
}

/** Pads a row number to two digits. */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Maps each finding row to its challenge, refusing challenges that do not cover each lens row and each batched added
 * row exactly once, or returns undefined before the challenge step. An added row outside every recorded batch is left
 * without a challenge, because the challenge round of its addition follows the queue that lists it.
 */
function readChallenges(
  challenges: QueueInputs['challenges'],
  rows: readonly QueueRow[],
): Map<string, Omit<ChallengeItem, 'row'>> | undefined {
  if (challenges === undefined) return undefined;
  const { items, batchedRows } = challenges;
  const findingRows = rows.filter((row) => row.type === 'finding');
  const findings = new Set(findingRows.map((row) => row.id));
  const due = findingRows.filter((row) => row.item.added === undefined || batchedRows.has(row.id)).map(({ id }) => id);
  checkChallengeCoverage(items, due, 'challenges/');
  for (const { row, into } of items) {
    const missing = (into ?? []).find((target) => !findings.has(target));
    if (missing !== undefined) {
      throw new CommandError(
        'invalid-input',
        `challenges/: ${row} is consolidated into ${missing}, which the queue has no finding row for`,
      );
    }
  }
  return new Map(items.map(({ row, ...challenge }) => [row, challenge]));
}

// endregion | Helpers

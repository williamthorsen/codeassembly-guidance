/** The stage 5 review queue: its rows, one type per human-review trigger. */
import { checkChallengeCoverage } from './challenge-input.ts';
import { CommandError } from './command-error.ts';
import {
  type ChallengeItem,
  type Guide,
  type QueueEntry,
  type ReadingNote,
  type Recommendations,
  type Refutation,
  type Severity,
  severityOf,
} from './input-schemas.ts';
import type { NamedLensReport } from './lens-reports.ts';
import type {
  CoverageRecord,
  EarlierFindingsFile,
  ExportRecord,
  MergedFile,
  MergedItem,
  Purpose,
  QueueFile,
  QueueRow,
  ReadingDepth,
  RulingReason,
  RunRecord,
  ScanResult,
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
  /** Every challenger's items once the run has reached the challenge step, and undefined before it. */
  challenges: readonly ChallengeItem[] | undefined;
  /** Each sensitive file's reading guide once the run has reached the reading-guide step, and undefined before it. */
  guides: ReadonlyMap<string, Guide> | undefined;
  /** In a retest, the earlier run's saved final findings and the IDs that the merge carried to its items. */
  earlier: { saved: EarlierFindingsFile; carried: ReadonlySet<string> } | undefined;
  /** In a retest, each item's earlier findings, as `match` linked or carried them, by item ID. */
  matches: ReadonlyMap<string, EarlierMatch[]>;
}

/** An earlier finding that `match` linked to a finding row's item or carried into it. */
export type EarlierMatch = Extract<QueueRow, { type: 'finding' }>['earlier'][number];

/**
 * Builds the queue: every merged item, with its challenge and whether it needs a ruling, in a retest each earlier final
 * finding that the merge did not carry, every dismissed scanner result, every untraced flow, each `--sensitive` path
 * with each of its files' reading guide, and, in a run that queues unread files, each group of them, with the run's
 * recommendation for each row, or its reading note for a sensitive-code row.
 */
export function buildQueue(inputs: QueueInputs): QueueFile {
  const rows: QueueRow[] = [
    ...buildFindingRows(inputs.merged, inputs.refutation, inputs.matches),
    ...buildEarlierRows(inputs.earlier, inputs.exported),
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
  const entries = inputs.recommendations?.items ?? [];
  checkEntries(entries, rows, 'recommendations.json');
  checkUnrecommendedRows(entries, rows);
  const notes = inputs.recommendations?.reading ?? [];
  checkReadingRows(notes, rows);
  const challengeOf = readChallenges(inputs.challenges, rows);
  const recommendationOf = new Map(entries.map(({ row, ...entry }) => [row, entry]));
  const noteOf = new Map(notes.map(({ row, note }) => [row, note]));
  return {
    commit: inputs.exported.commit,
    briefVersion: inputs.briefVersion,
    purpose: inputs.purpose,
    ...(inputs.readingDepth !== undefined && { readingDepth: inputs.readingDepth }),
    rows: rows.map((row): QueueRow => {
      if (row.type === 'earlier-finding') return row;
      if (row.type === 'sensitive-code') {
        const byFile = row.byFile?.map((entry) => ({ ...entry, guide: inputs.guides?.get(entry.file) ?? null }));
        return { ...row, byFile, reading: noteOf.get(row.id) ?? null };
      }
      const recommendation = recommendationOf.get(row.id) ?? null;
      if (row.type !== 'finding') return { ...row, recommendation };
      const challenge = challengeOf?.get(row.id) ?? null;
      return { ...row, recommendation, challenge, ruling: decideRuling(row.item, recommendation, challenge) };
    }),
  };
}

/**
 * Refuses an entry for a row that the queue does not contain, `changed` on a row that is not a finding, and `confirmed`
 * on a finding whose item has more than one lens severity, which would leave the confirmed severity ambiguous.
 */
export function checkEntries(entries: readonly QueueEntry[], rows: readonly QueueRow[], file: string): void {
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  for (const entry of entries) {
    const row = rowOf.get(entry.row);
    if (row === undefined) throw new CommandError('invalid-input', `${file}: the queue has no row ${entry.row}`);
    if (entry.disposition === 'changed' && row.type !== 'finding') {
      throw new CommandError('invalid-input', `${file}: ${entry.row} is not a finding, so it cannot be changed`);
    }
    if (entry.disposition === 'confirmed' && row.type === 'finding' && row.item.severities.length > 1) {
      throw new CommandError(
        'invalid-input',
        `${file}: ${entry.row} has more than one severity, so it takes \`changed\` with the confirmed severity`,
      );
    }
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

/** Builds an earlier-finding row per saved earlier finding that the merge did not carry, in the saved order. */
function buildEarlierRows(earlier: QueueInputs['earlier'], exported: ExportRecord): QueueRow[] {
  if (earlier === undefined) return [];
  const files = new Set(exported.files);
  return earlier.saved.findings
    .filter(({ id }) => !earlier.carried.has(id))
    .map((finding) => ({
      type: 'earlier-finding',
      id: finding.id,
      finding,
      earlierCommit: earlier.saved.commit,
      inExport: files.has(finding.file),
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
    items: inputs.merged.items.filter((item) => fileSet.has(item.file)).map((item) => item.id),
    reports: inputs.reports
      .filter(({ report }) => report.filesRead.some((file) => fileSet.has(file)))
      .map(({ name }) => name),
    byFile: files.map((file) => ({
      file,
      items: inputs.merged.items.filter((item) => item.file === file).map((item) => item.id),
      reports: inputs.reports.filter(({ report }) => report.filesRead.includes(file)).map(({ name }) => name),
      readers: inputs.reports
        .filter(({ report }) => report.filesRead.includes(file))
        .map(({ name, report }) => ({ label: report.lens.label, batch: splitReportName(name).batch })),
    })),
    reading: null,
    recommendation: null,
  };
}

/** Refuses a reading note for a row that the queue does not contain. */
function checkReadingRows(notes: readonly ReadingNote[], rows: readonly QueueRow[]): void {
  const ids = new Set(rows.map((row) => row.id));
  for (const { row } of notes) {
    if (!ids.has(row)) throw new CommandError('invalid-input', `recommendations.json: the queue has no row ${row}`);
  }
}

/** Refuses a recommendation for an earlier finding, on which the reviewer alone rules. */
function checkUnrecommendedRows(entries: readonly QueueEntry[], rows: readonly QueueRow[]): void {
  const earlier = new Set(rows.filter(({ type }) => type === 'earlier-finding').map(({ id }) => id));
  const recommended = entries.filter(({ row }) => earlier.has(row)).map(({ row }) => row);
  if (recommended.length > 0) {
    throw new CommandError(
      'invalid-input',
      `recommendations.json: ${recommended.join(', ')} are earlier findings, which take no recommendation`,
    );
  }
}

/** Pads a row number to two digits. */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Maps each finding row to its challenge, refusing challenges that do not cover each finding row exactly once, or
 * returns undefined before the challenge step.
 */
function readChallenges(
  challenges: readonly ChallengeItem[] | undefined,
  rows: readonly QueueRow[],
): Map<string, Omit<ChallengeItem, 'row'>> | undefined {
  if (challenges === undefined) return undefined;
  const findings = rows.filter((row) => row.type === 'finding').map((row) => row.id);
  checkChallengeCoverage(challenges, findings, 'challenges/');
  return new Map(challenges.map(({ row, ...challenge }) => [row, challenge]));
}

// endregion | Helpers

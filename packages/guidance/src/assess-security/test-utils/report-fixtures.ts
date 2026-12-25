import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { runCli } from '../cli.ts';
import type { RecordedLimit } from '../merge-schemas.ts';
import type { ReportNotes } from '../report-notes-schemas.ts';
import { updateRunRecord } from '../run-record.ts';
import { buildContext } from './build-context.ts';
import { buildReportNotes } from './build-report-notes.ts';
import { buildReviewedRun } from './build-reviewed-run.ts';
import { BRIEF_FILE, resolveReportTemplate } from './library-content.ts';

const CONTEXT = buildContext('/nowhere');

/** The brief before finding texts, under which a report shows the lens wording of each finding. */
const PRE_TEXT_BRIEF_VERSION = 23;

/** A disposition of every row of the rehearsal queue that `queueRun` builds. */
export const DISPOSITIONS = [
  { row: 'M01', disposition: 'confirmed', reason: 'The cookie is sent over HTTP.' },
  { row: 'M02', disposition: 'rejected', reason: 'The refuter is right.' },
  {
    row: 'M03',
    disposition: 'changed',
    likelihood: 3,
    impact: 3,
    condition: null,
    reason: 'Any user.',
    reviewer: 'Bo',
  },
  { row: 'semgrep-01', disposition: 'confirmed', reason: 'A constant.' },
  { row: 'U01', disposition: 'confirmed', reason: 'The queue is out of scope.' },
  { row: 'G01', disposition: 'confirmed', reason: 'Build scripts do not ship.' },
];

/**
 * Builds a run, a rehearsal begun under brief 23 unless the options say otherwise, and its queue, with any
 * recommendations and reading notes given, with `app/auth` and any further sensitive paths given as its sensitive code,
 * and with report notes unless `notes` is null.
 */
export function queueRun(
  options: {
    briefVersion?: 10 | 23 | 24 | 26 | 27 | 28;
    notes?: ReportNotes | null;
    recommendations?: ReadonlyArray<Record<string, unknown>>;
    reading?: ReadonlyArray<Record<string, unknown>>;
    run?: Parameters<typeof buildReviewedRun>[0];
    sensitive?: readonly string[];
  } = {},
): string {
  const {
    briefVersion = PRE_TEXT_BRIEF_VERSION,
    notes = buildReportNotes(),
    recommendations = [],
    reading,
    run = {},
    sensitive = [],
  } = options;
  const runDir = buildReviewedRun(run);
  updateRunRecord(runDir, (record) => ({ ...record, briefVersion }));
  if (recommendations.length > 0 || reading !== undefined) {
    writeFileSync(path.join(runDir, 'recommendations.json'), JSON.stringify({ items: recommendations, reading }));
  }
  if (notes !== null) writeFileSync(path.join(runDir, 'report-notes.json'), JSON.stringify(notes));
  const flags = [
    ...['app/auth', ...sensitive].flatMap((sensitivePath) => ['--sensitive', sensitivePath]),
    '--unread-reason',
    'scripts=Out of time.',
  ];
  const result = runCli(['queue', '--run-dir', runDir, '--brief', BRIEF_FILE, ...flags], CONTEXT);
  if (!result.ok) throw new Error(`queue failed: ${result.message}`);
  return runDir;
}

/** Runs `report` with the default template and the library's brief unless the options name others. */
export function report(
  runDir: string,
  options: { template?: string; brief?: string; extra?: readonly string[] } = {},
): ReturnType<typeof runCli> {
  const { template = resolveReportTemplate('default'), brief = BRIEF_FILE, extra = [] } = options;
  return runCli(['report', '--run-dir', runDir, '--template', template, '--brief', brief, ...extra], CONTEXT);
}

/**
 * Queues a run begun under the brief version, disposes of it with `DISPOSITIONS`, rules on a text with a weakness for
 * each final finding, and writes report notes with the fields given.
 */
export function ruleRun(briefVersion: 26 | 27 | 28, notes: Partial<ReportNotes>): string {
  const runDir = queueRun({ briefVersion, notes: buildReportNotes(notes) });
  writeDispositions(runDir, DISPOSITIONS);
  const texts = ['M01', 'M03'].map((row) => ({
    row,
    title: `${row} for the client`,
    description: `${row}: any user can read another user's account.`,
    attackPath: `${row}: request the account by its ID.`,
    fix: `${row}: check the owner of the account.`,
    weakness: { cwe: 'CWE-639', name: 'Authorization Bypass Through User-Controlled Key' },
  }));
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
  const ruled = runCli(['rule', '--run-dir', runDir], CONTEXT);
  if (!ruled.ok) throw new Error(`rule failed: ${ruled.message}`);
  return runDir;
}

/** Writes `dispositions.json` with the entries and attestations, by the reviewer Ada unless an entry names another. */
export function writeDispositions(
  runDir: string,
  items: ReadonlyArray<Record<string, unknown>>,
  read?: readonly string[],
): void {
  writeFileSync(path.join(runDir, 'dispositions.json'), JSON.stringify({ reviewer: 'Ada', items, read }));
}

/** Writes the limits into `added.json` and names the file in the run record, as `add` would. */
export function writeLimits(runDir: string, limits: readonly RecordedLimit[]): void {
  writeFileSync(path.join(runDir, 'added.json'), JSON.stringify({ items: [], limits }));
  updateRunRecord(runDir, (record) => ({ ...record, additions: { output: 'added.json', rounds: [] } }));
}

/** Writes a template into a scratch directory and returns its path. */
export function writeTemplate(content: string): string {
  const file = path.join(makeScratchDir('security-template-'), 'report-template.md');
  writeFileSync(file, content);
  return file;
}

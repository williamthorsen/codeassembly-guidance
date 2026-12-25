/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { clientViewOf } from './client-view.ts';
import { renderDrawerScript } from './drawer-script.ts';
import { inlineDrawer } from './inline-drawer.ts';
import { isStageReached, latestStage, type ReportCounts, type ReportView, viewAt } from './model.ts';
import { renderClientPage } from './render-client-page.ts';
import { renderReportPage } from './render-page.ts';
import { type Report, STAGE_IDS, type StageId } from './schema.ts';
import { validateReport, type ValidationError } from './validate.ts';
import { STANDARD_VOCABULARY } from './vocabulary.ts';

/**
 * The forms in which `render` writes a report: the detailed page for the developer, the client report, and the drawer
 * script that a prototype page loads.
 */
const FORMS = ['detailed', 'client', 'drawer'] as const;

type Form = (typeof FORMS)[number];

/** The JSON result of a command. */
export type AssessUsabilityResult =
  | { ok: true; command: 'init'; out: string }
  | { ok: true; command: 'record'; appended: number; skipped: number; stage: StageId; counts: ReportCounts }
  | { ok: true; command: 'validate'; stage: StageId; counts: ReportCounts }
  | { ok: true; command: 'render'; out: string; form: Form; stage: StageId; bytes: number; replaced?: boolean }
  | {
      ok: false;
      error:
        | 'file-exists'
        | 'invalid-args'
        | 'unreadable-file'
        | 'invalid-json'
        | 'invalid-page'
        | 'invalid-records'
        | 'invalid-report'
        | 'unknown-form'
        | 'unknown-stage'
        | 'stage-not-reached';
      message: string;
      errors?: ValidationError[];
    };

/** What the helper writes to stdout, and its exit code. */
export interface CliOutput {
  stdout: string;
  exitCode: 0 | 1;
}

const USAGE = `Usage: assess-usability <command> [options]

Writes the skeleton of a usability report file, appends stage records to it, validates it, and renders it
as the detailed report page, as the client report, or as the drawer that a prototype page loads.

Commands:
  init --out <file>
      Writes the skeleton of a report file: the standard vocabulary of effects, kinds, and reach, empty
      subject fields and method, and empty lists, and prints { ok, out }. The skeleton is not valid until
      its subject and method are filled in. Writes nothing, and fails with file-exists, when something
      already exists at the path.
  record <report.json> --records <file>
      Appends the records of a JSON array file to a valid report file, in file order, skipping each record
      that the report or an earlier entry of the file already contains, and writes the report only when the
      result validates. Prints { ok, appended, skipped, stage, counts }, the latter two as validate prints
      them for the result. It never edits an earlier record or any other section; every later stage writes
      its records through it.
  validate <report.json>
      Checks the report file and prints { ok, stage, counts }: the latest stage and the counts of the
      report's view at that stage.
  render <report.json> --out <file> [--stage <stage>] [--form <form>]
      Validates the report file, then writes the output of the form at the stage, which defaults to the
      latest stage, and prints { ok, out, form, stage, bytes }. Writes nothing when the file is invalid,
      the form is unknown, or the records do not reach the stage.
  render <report.json> --form drawer --page <page.html> [--stage <stage>]
      Inlines the drawer into an HTML page, in place of --out: replaces the <script data-usability-drawer>
      element that an earlier run inserted, or inserts one before the page's last </body>, and leaves the
      rest of the page unchanged. Prints { ok, out, form, stage, bytes, replaced }, with out the page's
      path. Writes nothing, and fails with invalid-page, when the page has neither.

Forms: detailed (the default), the page for the developer, with every section of the report; client,
the report for a client, which shows the findings and the changes that address them, omits the
lenses, sources, evidence, tickets, pull requests, files, and ideas, and prints as the PDF; drawer, one
script that a prototype page references with <script src> or inlines with --page, which defines and
mounts the usability-drawer element: It lists the client report's changes and findings, and marks
each change on the element of the page whose data-ur-demo attribute names the change's demo.

Stages, in order: ${STAGE_IDS.join(', ')}.

The report file is one JSON object: the subject that was assessed, the vocabulary of effects and kinds,
the lenses, the use cases that each lens walked, the findings, the groupings of findings that one change
would fix, the ideas, the unknowns, the method, an optional client section of the text written for a
client (summary, scope, and limits), and an append-only list of stage records. A disposition
record is written at triage; a solution record at triage, prototyping, or development. A record names a
grouping, an idea, or a finding outside every grouping as its subject. The stage of a
report is the stage of its latest-staged record, or assessed without any. The helper reference,
_data/usability/helper.md beside the deployed skills, describes every field.

Every command prints one JSON result on stdout and exits 1 on a failure, naming each failing field of an
invalid file in "errors". --help or -h, on the helper or on a command, prints this text.
`;

/** Executes the helper from `process.argv`, writing its output to stdout and exiting non-zero on a failure. */
async function main(): Promise<void> {
  try {
    const output = await runAssessUsability(process.argv.slice(2));
    process.stdout.write(output.stdout);
    process.exitCode = output.exitCode;
  } catch (error) {
    process.stderr.write(`assess-usability: ${describeError(error)}\n`);
    process.exit(1);
  }
}

if (isEntryPoint(import.meta.url, 'assess-usability')) {
  await main();
}

/**
 * Runs one command of the helper. A recoverable failure returns a JSON failure without writing anything; a system
 * failure while writing (out of disk, permission denied) propagates.
 *
 * @internal - Exported to allow testing.
 */
export async function runAssessUsability(argv: readonly string[]): Promise<CliOutput> {
  if (argv.includes('--help') || argv.includes('-h')) {
    return { stdout: USAGE, exitCode: 0 };
  }
  const result = await runCommand(argv);
  return { stdout: `${JSON.stringify(result, null, 2)}\n`, exitCode: result.ok ? 0 : 1 };
}

// region | Helpers

/** Writes the skeleton of a report file at a path at which nothing exists yet. */
async function init(out: string): Promise<AssessUsabilityResult> {
  const outPath = path.resolve(out);
  await mkdir(path.dirname(outPath), { recursive: true });
  try {
    await writeFile(outPath, `${JSON.stringify(buildSkeleton(), null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (isNodeError(error) && error.code === 'EEXIST') {
      return fail('file-exists', `${outPath} already exists; init does not overwrite a report file`);
    }
    throw error;
  }
  return { ok: true, command: 'init', out: outPath };
}

/** Serializes a value with its object keys sorted, so that two records equal in content serialize identically. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    isPlainObject(item) ? Object.fromEntries(Object.entries(item).toSorted(([a], [b]) => (a < b ? -1 : 1))) : item,
  );
}

/** Returns a failure result. */
function fail(
  error: Extract<AssessUsabilityResult, { ok: false }>['error'],
  message: string,
  errors?: ValidationError[],
): AssessUsabilityResult {
  return { ok: false, error, message, ...(errors !== undefined && { errors }) };
}

/** Returns the skeleton of a report file, whose subject and method the assessment fills in. */
function buildSkeleton(): Report {
  return {
    schema: 1,
    subject: {
      product: '',
      target: '',
      medium: '',
      repository: '',
      ticket: '',
      commit: '',
      assessedOn: '',
      evidenceRoot: '',
    },
    vocabulary: STANDARD_VOCABULARY,
    lenses: [],
    useCases: [],
    findings: [],
    groupings: [],
    ideas: [],
    unknowns: [],
    method: '',
    records: [],
  };
}

/** Returns where `render` writes, from its `--out` and `--page` flags, or the failure of a wrong combination. */
function resolveRenderTarget(
  values: Record<string, string | undefined>,
): AssessUsabilityResult | { out: string } | { page: string } {
  const out = values['out'];
  const page = values['page'];
  if (page === undefined) {
    return out === undefined
      ? fail('invalid-args', 'render requires --out <file>, or --page <page.html> with --form drawer; see --help')
      : { out };
  }
  if (out !== undefined) {
    return fail('invalid-args', 'render takes --out or --page, not both; see --help');
  }
  if (values['form'] !== 'drawer') {
    return fail('invalid-args', 'render takes --page only with --form drawer; see --help');
  }
  return { page };
}

/** Inlines the drawer's script into a page and replaces the page, or fails without writing it. */
async function inlineIntoPage(page: string, script: string, stage: StageId): Promise<AssessUsabilityResult> {
  const pagePath = path.resolve(page);
  let html: string;
  try {
    html = await readFile(pagePath, 'utf8');
  } catch (error) {
    return fail('unreadable-file', `${pagePath} could not be read: ${describeError(error)}`);
  }
  const inlined = inlineDrawer(html, script);
  if (!inlined.ok) {
    return fail('invalid-page', `${pagePath}: ${inlined.message}`);
  }
  await replaceFile(pagePath, inlined.html);
  return {
    ok: true,
    command: 'render',
    out: pagePath,
    form: 'drawer',
    stage,
    bytes: Buffer.byteLength(inlined.html, 'utf8'),
    replaced: inlined.replaced,
  };
}

/** Returns whether a value names a form. */
function isForm(value: string): value is Form {
  return FORMS.some((form) => form === value);
}

/** Returns whether a value is an error that carries a Node.js system error code. */
function isNodeError(value: unknown): value is NodeJS.ErrnoException {
  return value instanceof Error && 'code' in value;
}

/** Returns whether a value is a JSON object rather than an array or a primitive. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns whether a value names a stage. */
function isStageId(value: string): value is StageId {
  return STAGE_IDS.some((stage) => stage === value);
}

/** Writes a file through a temporary sibling renamed over it, so that a failed write leaves the original whole. */
async function replaceFile(filePath: string, content: string): Promise<void> {
  const temporary = `${filePath}.tmp-${process.pid}`;
  await writeFile(temporary, content, 'utf8');
  try {
    await rename(temporary, filePath);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** Renders the report's view in a form: a page, or the drawer's script. */
function renderForm(form: Form, view: ReportView): string {
  switch (form) {
    case 'client':
      return renderClientPage(clientViewOf(view));
    case 'detailed':
      return renderReportPage(view);
    case 'drawer':
      return renderDrawerScript(clientViewOf(view));
  }
}

/** Reads and parses a JSON file, returning its value or the failure. */
async function readJson(filePath: string): Promise<AssessUsabilityResult | { value: unknown }> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    return fail('unreadable-file', `${filePath} could not be read: ${describeError(error)}`);
  }
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    return fail('invalid-json', `${filePath} is not valid JSON: ${describeError(error)}`);
  }
}

/** Reads and validates a report file, returning the report or the failure. */
async function readReport(filePath: string): Promise<Report | AssessUsabilityResult> {
  const json = await readJson(filePath);
  if ('ok' in json) {
    return json;
  }
  return checkReport(filePath, json.value);
}

/** Validates a parsed report file, returning the report or the failure. */
function checkReport(filePath: string, value: unknown): Report | AssessUsabilityResult {
  const result = validateReport(value);
  if (!result.ok) {
    const count = result.errors.length;
    return fail('invalid-report', `${filePath} has ${count} invalid field${count === 1 ? '' : 's'}`, result.errors);
  }
  return result.report;
}

/**
 * Appends the records of a file to a valid report file, skipping those that it already contains, and replaces the
 * file only when the result validates.
 */
async function record(filePath: string, recordsPath: string): Promise<AssessUsabilityResult> {
  const report = await readReport(filePath);
  if ('ok' in report) {
    return report;
  }
  const json = await readJson(recordsPath);
  if ('ok' in json) {
    return json;
  }
  if (!Array.isArray(json.value)) {
    return fail('invalid-records', `${recordsPath} is not a JSON array of records`);
  }
  const seen = new Set(report.records.map((entry) => canonicalJson(entry)));
  const additions: unknown[] = [];
  const positions: number[] = [];
  for (const [position, entry] of json.value.entries()) {
    const key = canonicalJson(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    additions.push(entry);
    positions.push(position);
  }
  const combined = checkReport(filePath, {
    ...report,
    records: [...report.records, ...additions],
  });
  if ('ok' in combined) {
    return relocateRecordErrors(combined, report.records.length, positions);
  }
  if (additions.length > 0) {
    await replaceFile(path.resolve(filePath), `${JSON.stringify(combined, null, 2)}\n`);
  }
  const stage = latestStage(combined);
  return {
    ok: true,
    command: 'record',
    appended: additions.length,
    skipped: json.value.length - additions.length,
    stage,
    counts: viewAt(combined, stage).counts,
  };
}

/**
 * Rewrites each error path into an appended record, `records[{index}]` of the combined list, to
 * `--records[{position}]`, the record's position in the records file.
 */
function relocateRecordErrors(
  result: AssessUsabilityResult,
  existingCount: number,
  positions: readonly number[],
): AssessUsabilityResult {
  if (result.ok || result.errors === undefined) {
    return result;
  }
  const errors = result.errors.map((error) => {
    const match = /^records\[(\d+)\]/.exec(error.path);
    const index = match?.[1];
    if (match === null || index === undefined) {
      return error;
    }
    const position = positions[Number(index) - existingCount];
    return position === undefined
      ? error
      : { ...error, path: `--records[${position}]${error.path.slice(match[0].length)}` };
  });
  return { ...result, errors };
}

/**
 * Renders the report in the requested form at the requested stage, and writes it to its own file or, for the drawer,
 * inlines it into a page.
 */
async function render(
  filePath: string,
  target: { out: string } | { page: string },
  stage: string | undefined,
  form = 'detailed',
): Promise<AssessUsabilityResult> {
  const report = await readReport(filePath);
  if ('ok' in report) {
    return report;
  }
  if (!isForm(form)) {
    return fail('unknown-form', `--form "${form}" is not one of ${FORMS.join(', ')}`);
  }
  const targetStage = stage ?? latestStage(report);
  if (!isStageId(targetStage)) {
    return fail('unknown-stage', `--stage "${targetStage}" is not one of ${STAGE_IDS.join(', ')}`);
  }
  if (!isStageReached(report, targetStage)) {
    return fail('stage-not-reached', `the records reach ${latestStage(report)}, not ${targetStage}`);
  }
  const output = renderForm(form, viewAt(report, targetStage));
  if ('page' in target) {
    return inlineIntoPage(target.page, output, targetStage);
  }
  const outPath = path.resolve(target.out);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, output, 'utf8');
  return {
    ok: true,
    command: 'render',
    out: outPath,
    form,
    stage: targetStage,
    bytes: Buffer.byteLength(output, 'utf8'),
  };
}

/** Parses the argv and runs its command. */
async function runCommand(argv: readonly string[]): Promise<AssessUsabilityResult> {
  const [command, ...rest] = argv;
  let scanned;
  try {
    scanned = scanFlags(rest, [
      { name: 'form', takesValue: true },
      { name: 'out', takesValue: true },
      { name: 'page', takesValue: true },
      { name: 'records', takesValue: true },
      { name: 'stage', takesValue: true },
    ]);
  } catch (error) {
    return fail('invalid-args', describeError(error));
  }
  const values = valueFlagMap(scanned.flags);
  const [filePath, ...extra] = scanned.positionals;
  if (command === 'init') {
    if (scanned.positionals.length > 0 || scanned.flags.some((flag) => flag.name !== 'out')) {
      return fail('invalid-args', 'init takes only --out <file>; see --help');
    }
    const initOut = values['out'];
    if (initOut === undefined) {
      return fail('invalid-args', 'init requires --out <file>; see --help');
    }
    return init(initOut);
  }
  if (command !== 'record' && command !== 'validate' && command !== 'render') {
    return fail(
      'invalid-args',
      `expected the command init, record, validate, or render, got ${command ?? 'none'}; see --help`,
    );
  }
  if (filePath === undefined || extra.length > 0) {
    return fail('invalid-args', `${command} takes one report file; see --help`);
  }
  if (command === 'record') {
    const recordsPath = values['records'];
    if (recordsPath === undefined || scanned.flags.some((flag) => flag.name !== 'records')) {
      return fail('invalid-args', 'record takes only --records <file>; see --help');
    }
    return record(filePath, recordsPath);
  }
  if (command === 'validate') {
    if (scanned.flags.length > 0) {
      return fail('invalid-args', 'validate does not take any flag; see --help');
    }
    const report = await readReport(filePath);
    if ('ok' in report) {
      return report;
    }
    const stage = latestStage(report);
    return { ok: true, command: 'validate', stage, counts: viewAt(report, stage).counts };
  }
  if (values['records'] !== undefined) {
    return fail('invalid-args', 'render does not take --records; see --help');
  }
  const target = resolveRenderTarget(values);
  if ('ok' in target) {
    return target;
  }
  return render(filePath, target, values['stage'], values['form']);
}

// endregion | Helpers

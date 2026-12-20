/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { clientViewOf } from './client-view.ts';
import { renderDrawerScript } from './drawer-script.ts';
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
  | { ok: true; command: 'validate'; stage: StageId; counts: ReportCounts }
  | { ok: true; command: 'render'; out: string; form: Form; stage: StageId; bytes: number }
  | {
      ok: false;
      error:
        | 'file-exists'
        | 'invalid-args'
        | 'unreadable-file'
        | 'invalid-json'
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

Writes the skeleton of a usability report file, validates a report file, and renders it as the detailed
report page, as the client report, or as the drawer that a prototype page loads.

Commands:
  init --out <file>
      Writes the skeleton of a report file: the standard vocabulary of effects, kinds, and reach, empty
      subject fields and method, and empty lists, and prints { ok, out }. The skeleton is not valid until
      its subject and method are filled in. Writes nothing, and fails with file-exists, when something
      already exists at the path.
  validate <report.json>
      Checks the report file and prints { ok, stage, counts }: the latest stage and the counts of the
      report's view at that stage.
  render <report.json> --out <file> [--stage <stage>] [--form <form>]
      Validates the report file, then writes the output of the form at the stage, which defaults to the
      latest stage, and prints { ok, out, form, stage, bytes }. Writes nothing when the file is invalid,
      the form is unknown, or the records do not reach the stage.

Forms: detailed (the default), the page for the developer, with every section of the report; client,
the report for a client, which shows the findings and the changes that address them, omits the
lenses, sources, evidence, tickets, pull requests, files, and ideas, and prints as the PDF; drawer, one
script that a prototype page references with <script src> or inlines, which defines and mounts the
usability-drawer element: It lists the client report's changes and findings, and marks each change on
the element of the page whose data-ur-demo attribute names the change's demo.

Stages, in order: ${STAGE_IDS.join(', ')}.

The report file is one JSON object: the subject that was assessed, the vocabulary of effects and kinds,
the lenses, the use cases that each lens walked, the findings, the groupings of findings that one change
would fix, the ideas, the unknowns, the method, an optional client section of the text written for a
client (summary, scope, and limits), and an append-only list of stage records. A disposition
record is written at triage; a solution record at triage, prototyping, or development. The stage of a
report is the stage of its latest-staged record, or assessed without any. The helper's doc,
docs/assess-usability-helper.md, describes every field.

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

/** Returns whether a value names a form. */
function isForm(value: string): value is Form {
  return FORMS.some((form) => form === value);
}

/** Returns whether a value is an error that carries a Node.js system error code. */
function isNodeError(value: unknown): value is NodeJS.ErrnoException {
  return value instanceof Error && 'code' in value;
}

/** Returns whether a value names a stage. */
function isStageId(value: string): value is StageId {
  return STAGE_IDS.some((stage) => stage === value);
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

/** Reads and validates a report file, returning the report or the failure. */
async function readReport(filePath: string): Promise<Report | AssessUsabilityResult> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    return fail('unreadable-file', `${filePath} could not be read: ${describeError(error)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return fail('invalid-json', `${filePath} is not valid JSON: ${describeError(error)}`);
  }
  const result = validateReport(parsed);
  if (!result.ok) {
    const count = result.errors.length;
    return fail('invalid-report', `${filePath} has ${count} invalid field${count === 1 ? '' : 's'}`, result.errors);
  }
  return result.report;
}

/** Renders the report in the requested form at the requested stage and writes the page. */
async function render(
  filePath: string,
  out: string,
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
  const target = stage ?? latestStage(report);
  if (!isStageId(target)) {
    return fail('unknown-stage', `--stage "${target}" is not one of ${STAGE_IDS.join(', ')}`);
  }
  if (!isStageReached(report, target)) {
    return fail('stage-not-reached', `the records reach ${latestStage(report)}, not ${target}`);
  }
  const view = viewAt(report, target);
  const page = renderForm(form, view);
  const outPath = path.resolve(out);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, page, 'utf8');
  return { ok: true, command: 'render', out: outPath, form, stage: target, bytes: Buffer.byteLength(page, 'utf8') };
}

/** Parses the argv and runs its command. */
async function runCommand(argv: readonly string[]): Promise<AssessUsabilityResult> {
  const [command, ...rest] = argv;
  let scanned;
  try {
    scanned = scanFlags(rest, [
      { name: 'form', takesValue: true },
      { name: 'out', takesValue: true },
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
  if (command !== 'validate' && command !== 'render') {
    return fail('invalid-args', `expected the command init, validate, or render, got ${command ?? 'none'}; see --help`);
  }
  if (filePath === undefined || extra.length > 0) {
    return fail('invalid-args', `${command} takes one report file; see --help`);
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
  const out = values['out'];
  if (out === undefined) {
    return fail('invalid-args', 'render requires --out <file>; see --help');
  }
  return render(filePath, out, values['stage'], values['form']);
}

// endregion | Helpers

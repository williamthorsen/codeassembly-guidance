/* eslint n/no-process-exit: off -- CLI entry point: The process must exit with the helper's resolved exit code, and `main` runs only behind the `isEntryPoint()` guard, never on import as a library. */
/* eslint unicorn/no-process-exit: off -- same as above. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { isEntryPoint } from '../lib/is-entry-point.ts';
import { scanFlags, valueFlagMap } from '../lib/parse-flags.ts';
import { type AssessUsabilityResult, type CliOutput, fail } from './cli-result.ts';
import { latestStage, viewAt } from './model.ts';
import { record } from './record-command.ts';
import { render, resolveRenderTarget } from './render-command.ts';
import { readReport } from './report-files.ts';
import { type Report, STAGE_IDS } from './schema.ts';
import { STANDARD_VOCABULARY } from './vocabulary.ts';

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

/** Returns whether a value is an error that carries a Node.js system error code. */
function isNodeError(value: unknown): value is NodeJS.ErrnoException {
  return value instanceof Error && 'code' in value;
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

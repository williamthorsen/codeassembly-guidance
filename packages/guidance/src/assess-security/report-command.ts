/** The `report` command: the stage 6 report, rendered from the queue, the dispositions, and the report notes. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { readAddedItems } from './add.ts';
import { readChain } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import type { CommandSuccess } from './data-commands.ts';
import { readLenses } from './lens-file.ts';
import { readLensReports } from './lens-reports.ts';
import { QueueFileSchema } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { buildReport } from './report.ts';
import { resolveDispositions } from './report-dispositions.ts';
import { DispositionsSchema, ReportNotesSchema } from './report-input-schemas.ts';
import { readSeverityDefinitions, renderReport } from './report-render.ts';
import { buildSarif } from './report-sarif.ts';
import { readReportTemplate } from './report-template.ts';
import { readRepositoryUri } from './repository-uri.ts';
import { resolveBrief } from './resolve-brief.ts';
import { requireQueueInputs } from './review-commands.ts';
import { DISPOSITIONS_FILE, REPORT_FILE, REPORT_NOTES_FILE, SARIF_FILE } from './run-files.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import { RECORDS_BRIEF_VERSION } from './schemas.ts';

/** The directory, beside the brief, that holds the library's report templates. */
const REPORT_TEMPLATES_DIR = 'report-templates';

/**
 * Records the reviewer's dispositions and attestations of the queue in the run record and renders the stage 6 report
 * through the template, from the run's data and `report-notes.json`. It refuses with `undisposed-items` while any row
 * other than a sensitive-code row lacks a disposition, and with `missing-report-notes` before the notes exist. The
 * run's brief, `options.brief` or else the recorded one, supplies the severity definitions, the directory against which
 * a relative lens path resolves, and, beside it, the library template of the template's variant. It also writes the
 * report's final findings as a SARIF log to `report.sarif` in the run directory, naming the reviewed repository by the
 * `origin` remote that `options.git` reads from the export's root, and without it when that read fails. A second run
 * replaces the dispositions, the report, and the log.
 */
export function runReport(
  runDir: string,
  options: {
    out: string | undefined;
    template: string;
    brief: string | undefined;
    git: (args: readonly string[], root: string) => string;
  },
): CommandSuccess {
  const record = readRunRecord(runDir);
  if (record.queue === undefined)
    throw new CommandError('missing-queue', 'the run record has no queue; run `queue` first');
  const { coverage } = requireQueueInputs(record);
  const exported = requireExport(record);
  const notesFile = path.join(runDir, REPORT_NOTES_FILE);
  if (!existsSync(notesFile)) {
    throw new CommandError('missing-report-notes', `${notesFile} does not exist; the run writes it at stage 6`);
  }
  const notes = readInput(notesFile, ReportNotesSchema);
  const template = readReportTemplate(options.template);
  const brief = resolveBrief(record, options.brief);
  const briefDir = path.dirname(brief);
  const severityDefinitions = readSeverityDefinitions(readFileSync(brief, 'utf8'), brief);
  const baseTemplate = readReportTemplate(path.join(briefDir, REPORT_TEMPLATES_DIR, `${template.variant}.md`));
  const queue = readInput(path.join(runDir, record.queue.output), QueueFileSchema);
  const { dispositions, attestations } = resolveDispositions(
    queue,
    readInput(path.join(runDir, DISPOSITIONS_FILE), DispositionsSchema),
  );
  const reports = readLensReports(runDir);
  const chain = record.briefVersion < RECORDS_BRIEF_VERSION ? undefined : readChain(runDir);
  if (chain !== undefined && chain.length > 1 && chain.at(-1)?.index.seal === undefined) {
    throw new CommandError(
      'unsealed-run',
      "a retest's report states each finding's status, which is final only once the run is sealed; run `seal` first",
    );
  }
  const report = buildReport({
    queue,
    limits: readAddedItems(runDir, record).limits,
    review: { dispositions, attestations },
    reports,
    coverage,
    exported,
    tools: record.baseline?.tools ?? [],
    lenses: readLenses(
      reports,
      briefDir,
      queue.rows.flatMap((row) => {
        if (row.type !== 'finding') return [];
        const { carried, added } = row.item;
        return [
          ...(carried === undefined ? [] : [{ lens: carried.lens, source: { finding: carried.finding } }]),
          ...(added === undefined ? [] : [{ lens: added.lens, source: { added: row.id } }]),
        ];
      }),
    ),
    notes,
    template,
    baseTemplate,
    chain,
  });
  const output = options.out ?? REPORT_FILE;
  writeFileSync(path.resolve(runDir, output), renderReport(report, template, severityDefinitions), 'utf8');
  const repositoryUri = readRepositoryUri(exported.root, options.git);
  writeFileSync(path.join(runDir, SARIF_FILE), `${JSON.stringify(buildSarif(report, { repositoryUri }), null, 2)}\n`);
  updateRunRecord(runDir, (current) => ({
    ...current,
    report: {
      output,
      template: options.template,
      notes: REPORT_NOTES_FILE,
      sarif: SARIF_FILE,
      dispositions,
      attestations,
    },
  }));
  return { ok: true, output, sarif: { output: SARIF_FILE, provenance: repositoryUri !== null }, ...report };
}

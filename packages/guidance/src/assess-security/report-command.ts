/** The `report` command: the stage 6 report, rendered from the queue, the dispositions, and the report notes. */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { readAddedItems } from './add.ts';
import type { ResolvedReview } from './attestation.ts';
import { readChain } from './chain-status.ts';
import { CommandError } from './command-error.ts';
import type { CommandSuccess } from './data-commands.ts';
import { renderDeliverable } from './deliverable-html.ts';
import { readLenses } from './lens-file.ts';
import { readLensReports } from './lens-reports.ts';
import { type BrowserProbe, printPdf, resolveBrowser } from './pdf-renderer.ts';
import { QueueFileSchema } from './queue-schemas.ts';
import { readInput } from './read-input.ts';
import { buildReport, type ReportResult } from './report.ts';
import { resolveDispositions } from './report-dispositions.ts';
import { DispositionsSchema } from './report-input-schemas.ts';
import { ReportNotesSchema } from './report-notes-schemas.ts';
import { readSeverityDefinitions, renderReport } from './report-render.ts';
import { buildSarif } from './report-sarif.ts';
import { readReportTemplate, type ReportTemplate } from './report-template.ts';
import { readRepositoryUri } from './repository-uri.ts';
import { resolveBrief } from './resolve-brief.ts';
import { requireQueueInputs } from './review-commands.ts';
import {
  DELIVERABLE_HTML_FILE,
  DELIVERABLE_PDF_FILE,
  DISPOSITIONS_FILE,
  REPORT_FILE,
  REPORT_NOTES_FILE,
  SARIF_FILE,
} from './run-files.ts';
import { readRunRecord, requireExport, updateRunRecord } from './run-record.ts';
import type { RunRecord } from './run-record-schemas.ts';
import { type ExportRecord, RECORDS_BRIEF_VERSION } from './schemas.ts';
import type { ToolDependencies } from './tools.ts';

/** What `report` takes besides the run directory. */
export interface ReportOptions {
  out: string | undefined;
  template: string;
  brief: string | undefined;
  git: (args: readonly string[], root: string) => string;
  /** The browser that `--chrome` names, which the search for one tries first. */
  chrome: string | undefined;
  browser: BrowserProbe;
  tools: ToolDependencies;
  /** The directory under which the browser's temporary profile is created. */
  tmpdir: string;
}

/** The deliverable as `report` wrote it: the HTML, and the PDF with its page count or the reason that it is missing. */
export type DeliverableOutcome =
  { html: string; pdf: { output: string; pages: number | null } | { reason: string } } | { reason: string };

/** The directory, beside the brief, that holds the library's report templates. */
const REPORT_TEMPLATES_DIR = 'report-templates';

/** The report that `loadReport` builds from a run, with what the deliverable is rendered from. */
export interface LoadedReport {
  record: RunRecord;
  report: ReportResult;
  template: ReportTemplate;
  severityDefinitions: string;
  dispositions: ResolvedReview['dispositions'];
  attestations: ResolvedReview['attestations'];
  exported: ExportRecord;
}

/**
 * Builds the run's report from the queue, the dispositions, the lens reports, and `report-notes.json`, through the
 * template and the brief that `options` names, the brief defaulting to the recorded one. It refuses with
 * `missing-queue` before the queue exists, with `missing-report-notes` before the notes exist, and with `unsealed-run`
 * in a retest whose run is not sealed, and makes every check of `buildReport`.
 */
export function loadReport(runDir: string, options: { template: string; brief: string | undefined }): LoadedReport {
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
  return { record, report, template, severityDefinitions, dispositions, attestations, exported };
}

/**
 * Records the reviewer's dispositions and attestations of the queue in the run record and renders the stage 6 report
 * through the template, from the run's data and `report-notes.json`. It refuses with `undisposed-items` while any row
 * other than a sensitive-code row lacks a disposition, and with `missing-report-notes` before the notes exist. The
 * run's brief, `options.brief` or else the recorded one, supplies the severity definitions, the directory against which
 * a relative lens path resolves, and, beside it, the library template of the template's variant. It also writes the
 * report's final findings as a SARIF log to `report.sarif` in the run directory, naming the reviewed repository by the
 * `origin` remote that `options.git` reads from the export's root, and without it when that read fails. From the
 * report's client-facing data it writes the deliverable, `deliverable.html`, and has the machine's Chrome-family
 * browser print it to `deliverable.pdf`; without a browser it writes the HTML alone, and without the notes'
 * `document` it writes neither, and the result's `deliverableFiles` names the reason. A second run replaces the
 * dispositions, the report, the log, and the deliverable.
 */
export function runReport(runDir: string, options: ReportOptions): CommandSuccess {
  const { report, template, severityDefinitions, dispositions, attestations, exported } = loadReport(runDir, options);
  const output = options.out ?? REPORT_FILE;
  writeFileSync(path.resolve(runDir, output), renderReport(report, template, severityDefinitions), 'utf8');
  const repositoryUri = readRepositoryUri(exported.root, options.git);
  writeFileSync(path.join(runDir, SARIF_FILE), `${JSON.stringify(buildSarif(report, { repositoryUri }), null, 2)}\n`);
  const deliverableFiles = writeDeliverable(runDir, report, { template, severityDefinitions }, options);
  updateRunRecord(runDir, (current) => ({
    ...current,
    report: {
      output,
      template: options.template,
      notes: REPORT_NOTES_FILE,
      sarif: SARIF_FILE,
      ...('html' in deliverableFiles && {
        deliverable: {
          html: deliverableFiles.html,
          ...('output' in deliverableFiles.pdf && { pdf: deliverableFiles.pdf.output }),
        },
      }),
      dispositions,
      attestations,
    },
  }));
  return {
    ok: true,
    output,
    sarif: { output: SARIF_FILE, provenance: repositoryUri !== null },
    deliverableFiles,
    ...report,
  };
}

// region | Helpers

/**
 * Writes the deliverable's HTML into the run directory and prints it to PDF, removing the files of an earlier run
 * that this one does not write again.
 */
function writeDeliverable(
  runDir: string,
  report: ReportResult,
  rendering: { template: ReportTemplate; severityDefinitions: string },
  options: ReportOptions,
): DeliverableOutcome {
  const html = path.join(runDir, DELIVERABLE_HTML_FILE);
  const pdf = path.join(runDir, DELIVERABLE_PDF_FILE);
  rmSync(pdf, { force: true });
  if (report.document === undefined) {
    rmSync(html, { force: true });
    return { reason: 'the report notes have no document, which a run begun before brief 28 does not require' };
  }
  writeFileSync(html, renderDeliverable(report, { document: report.document, ...rendering }), 'utf8');
  const browser = resolveBrowser(options.chrome, options.browser, options.tools);
  if ('reason' in browser) return { html: DELIVERABLE_HTML_FILE, pdf: browser };
  const printed = printPdf({ browser: browser.path, html, pdf, tmpdir: options.tmpdir }, options.tools);
  return {
    html: DELIVERABLE_HTML_FILE,
    pdf: 'reason' in printed ? printed : { output: DELIVERABLE_PDF_FILE, pages: printed.pages },
  };
}

// endregion | Helpers

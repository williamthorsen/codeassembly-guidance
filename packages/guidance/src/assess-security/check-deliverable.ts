/** The `check-deliverable` command: the stage 6 check of the deliverable before the reviewer approves it. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CommandError } from './command-error.ts';
import type { CommandSuccess } from './data-commands.ts';
import { CHECKED_BLOCKS, checkRenderedFacts, type DeliverableProblem } from './deliverable-facts.ts';
import { checkProse, listCitations, type TermCitation } from './deliverable-prose.ts';
import { extractDeliverableText } from './deliverable-text.ts';
import { readLensReports } from './lens-reports.ts';
import { readInput } from './read-input.ts';
import { loadReport } from './report-command.ts';
import { ReportNotesSchema } from './report-input-schemas.ts';
import { listTemplateBlocks, type ReportBlock } from './report-template.ts';
import {
  DELIVERABLE_CHECK_FILE,
  DELIVERABLE_REVIEW_DIR,
  DELIVERABLE_TEXT_FILE,
  REPORT_NOTES_FILE,
} from './run-files.ts';
import { readRunRecord } from './run-record.ts';

/** The result that `check-deliverable` writes to `check.json` and prints. */
export interface DeliverableCheck {
  passed: boolean;
  /** The deliverable that the check read, by its path in the run directory and the SHA-256 of its content. */
  html: { file: string; sha256: string };
  problems: DeliverableProblem[];
  /** Each block whose facts the check reads and that the template does not place. */
  skipped: ReportBlock[];
  citations: TermCitation[];
  check: string;
  text: string;
}

/**
 * Checks the `deliverable.html` that `report` last wrote against the report that the run's current inputs build, under
 * the template that the run record's report names: its rendered facts, and the client-facing prose of
 * `report-notes.json`. It writes the result to `deliverable-review/check.json` and the deliverable's text to
 * `deliverable-review/text.md`, replacing earlier ones, and passes when it finds no problem. It refuses with
 * `missing-deliverable` when the run record does not name a deliverable or its file does not exist.
 */
export function runCheckDeliverable(runDir: string, options: { brief: string | undefined }): CommandSuccess {
  const recorded = readRunRecord(runDir).report;
  const htmlFile = recorded?.deliverable?.html;
  const templateFile = recorded?.template;
  if (htmlFile === undefined || templateFile === undefined || !existsSync(path.join(runDir, htmlFile))) {
    throw new CommandError(
      'missing-deliverable',
      'the run has no deliverable.html; run `report` with report notes that state the `document`',
    );
  }
  const { report, template } = loadReport(runDir, { template: templateFile, brief: options.brief });
  const html = readFileSync(path.join(runDir, htmlFile), 'utf8');
  const notes = readInput(path.join(runDir, REPORT_NOTES_FILE), ReportNotesSchema);
  const placed = new Set(listTemplateBlocks(template));
  const problems = [
    ...checkRenderedFacts(html, report, placed),
    ...checkProse(notes, {
      report,
      lensSlugs: listLensSlugs(runDir),
      toolNames: report.scope.tools.map(({ name }) => name),
    }),
  ];
  const result: DeliverableCheck = {
    passed: problems.length === 0,
    html: { file: htmlFile, sha256: createHash('sha256').update(html).digest('hex') },
    problems,
    skipped: CHECKED_BLOCKS.filter((block) => !placed.has(block)),
    citations: listCitations(notes),
    check: DELIVERABLE_CHECK_FILE,
    text: DELIVERABLE_TEXT_FILE,
  };
  mkdirSync(path.join(runDir, DELIVERABLE_REVIEW_DIR), { recursive: true });
  writeFileSync(path.join(runDir, DELIVERABLE_CHECK_FILE), `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(path.join(runDir, DELIVERABLE_TEXT_FILE), extractDeliverableText(html));
  return { ok: true, ...result };
}

// region | Helpers

/** Lists the slug of each lens that the run's lens reports name: the lens file's basename without `.md`. */
function listLensSlugs(runDir: string): string[] {
  const slugs = readLensReports(runDir).map(({ report }) => path.basename(report.lens.path, '.md'));
  return [...new Set(slugs)];
}

// endregion | Helpers

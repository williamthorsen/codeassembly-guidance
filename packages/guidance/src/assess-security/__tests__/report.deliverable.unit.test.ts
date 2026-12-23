import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type CommandContext, runCli } from '../cli.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildCoveringThemes, buildDocumentFacts } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';
import { ruleRun } from '../test-utils/report-fixtures.ts';
import type { Invocation, ToolOutcome } from '../tools.ts';

const NOTES = { themes: buildCoveringThemes(['M01', 'M03']), document: buildDocumentFacts() };

describe('report with a deliverable', () => {
  it('writes the HTML alone on a machine without a browser, with every finding, and states why the PDF is missing', () => {
    const runDir = ruleRun(28, NOTES);

    const result = runReport(runDir, buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: true,
      deliverableFiles: {
        html: 'deliverable.html',
        pdf: { reason: 'no Chrome-family browser was found; install one, set CHROME_PATH, or pass --chrome' },
      },
    });
    const html = readFileSync(path.join(runDir, 'deliverable.html'), 'utf8');
    expect(html).toContain('<h4>M01: M01 for the client</h4>');
    expect(html).toContain('<h4>M03: M03 for the client</h4>');
    expect(existsSync(path.join(runDir, 'deliverable.pdf'))).toBe(false);
    expect(readRunRecord(runDir).report?.deliverable).toEqual({ html: 'deliverable.html' });
  });

  it('prints the PDF with the browser that --chrome names, and records both files and the page count', () => {
    const runDir = ruleRun(28, NOTES);
    const calls: Invocation[] = [];
    const context = browserContext('/opt/chrome', (invocation) => {
      calls.push(invocation);
      writeFileSync(path.join(runDir, 'deliverable.pdf'), '%PDF-1.4\n<</Type /Page>>\n<</Type /Page>>\n');
      return { exitCode: 0, stdout: '', stderr: '' };
    });

    const result = runReport(runDir, context, ['--chrome', '/opt/chrome']);

    expect(result).toMatchObject({
      ok: true,
      deliverableFiles: { html: 'deliverable.html', pdf: { output: 'deliverable.pdf', pages: 2 } },
    });
    expect(calls.map(({ command }) => command)).toEqual(['/opt/chrome']);
    expect(calls[0]?.args.at(-1)).toBe(`file://${path.join(runDir, 'deliverable.html')}`);
    expect(readRunRecord(runDir).report?.deliverable).toEqual({ html: 'deliverable.html', pdf: 'deliverable.pdf' });
  });

  it('keeps the report, the log, and the HTML when the print fails, and removes the PDF of an earlier run', () => {
    const runDir = ruleRun(28, NOTES);
    writeFileSync(path.join(runDir, 'deliverable.pdf'), 'stale');
    const context = browserContext('/opt/chrome', () => ({ exitCode: 1, stdout: '', stderr: 'no display\n' }));

    const result = runReport(runDir, context, ['--chrome', '/opt/chrome']);

    expect(result).toMatchObject({
      ok: true,
      deliverableFiles: { pdf: { reason: '/opt/chrome exited 1 without writing the PDF: no display' } },
    });
    for (const file of ['report.md', 'report.sarif', 'deliverable.html']) {
      expect(existsSync(path.join(runDir, file))).toBe(true);
    }
    expect(existsSync(path.join(runDir, 'deliverable.pdf'))).toBe(false);
    expect(readRunRecord(runDir).report?.deliverable).toEqual({ html: 'deliverable.html' });
  });

  it('writes neither file for a run begun before brief 28 whose notes have no document, and names the reason', () => {
    const runDir = ruleRun(27, { themes: NOTES.themes });

    const result = runReport(
      runDir,
      browserContext('/opt/chrome', () => ({ spawnError: 'must not run' })),
    );

    expect(result).toMatchObject({
      ok: true,
      deliverableFiles: {
        reason: 'the report notes have no document, which a run begun before brief 28 does not require',
      },
    });
    expect(existsSync(path.join(runDir, 'deliverable.html'))).toBe(false);
    expect(readRunRecord(runDir).report?.deliverable).toBeUndefined();
  });
});

// region | Helpers

/** Builds a context whose machine has one browser, at the path, which `run` stands in for. */
function browserContext(browser: string, run: (invocation: Invocation) => ToolOutcome): CommandContext {
  const base = buildContext('/nowhere');
  return {
    ...base,
    tmpdir: makeScratchDir('report-deliverable-'),
    browser: { chromePath: browser, exists: (file) => file === browser },
    scan: { ...base.scan, runTool: run },
  };
}

/** Runs `report` on the run under the library's default template and brief. */
function runReport(runDir: string, context: CommandContext, flags: string[] = []): ReturnType<typeof runCli> {
  return runCli(
    ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE, ...flags],
    context,
  );
}

// endregion | Helpers

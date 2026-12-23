import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { type BrowserProbe, countPdfPages, printPdf, resolveBrowser } from '../pdf-renderer.ts';
import type { Invocation, ToolOutcome } from '../tools.ts';

const CHROME_APP = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const EDGE_APP = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';

describe(resolveBrowser, () => {
  it('prefers the flag to CHROME_PATH, CHROME_PATH to an application, and an application to PATH', () => {
    const which = (command: string): string | undefined => (command === 'chromium' ? '/bin/chromium' : undefined);
    const files = ['/flag/chrome', '/env/chrome', EDGE_APP, CHROME_APP];

    expect(resolveBrowser('/flag/chrome', probe(files, '/env/chrome'), { which })).toEqual({ path: '/flag/chrome' });
    expect(resolveBrowser(undefined, probe(files, '/env/chrome'), { which })).toEqual({ path: '/env/chrome' });
    expect(resolveBrowser(undefined, probe(files), { which })).toEqual({ path: CHROME_APP });
    expect(resolveBrowser(undefined, probe([EDGE_APP]), { which })).toEqual({ path: EDGE_APP });
    expect(resolveBrowser(undefined, probe([]), { which })).toEqual({ path: '/bin/chromium' });
  });

  it('reports a flag or a CHROME_PATH that names a missing file, without falling back to another browser', () => {
    const which = (): string => '/bin/chromium';

    expect(resolveBrowser('/flag/chrome', probe([CHROME_APP]), { which })).toEqual({
      reason: '--chrome names /flag/chrome, which does not exist',
    });
    expect(resolveBrowser(undefined, probe([CHROME_APP], '/env/chrome'), { which })).toEqual({
      reason: 'CHROME_PATH names /env/chrome, which does not exist',
    });
  });

  it('reports a machine without a browser', () => {
    expect(resolveBrowser(undefined, probe([]), { which: () => undefined })).toEqual({
      reason: 'no Chrome-family browser was found; install one, set CHROME_PATH, or pass --chrome',
    });
  });
});

describe(printPdf, () => {
  it('prints headless on a temporary profile, without the browser header and footer, and counts the pages', () => {
    const { job, tmpdir } = buildJob();
    const calls: Invocation[] = [];

    const result = printPdf(job, {
      which: () => undefined,
      runTool(invocation) {
        calls.push(invocation);
        writeFileSync(job.pdf, pdfOf(3));
        return { exitCode: 0, stdout: '', stderr: '' };
      },
    });

    expect(result).toEqual({ pages: 3 });
    const [call] = calls;
    expect(call?.command).toBe('/bin/chrome');
    expect(call?.args).toEqual([
      '--headless',
      '--disable-gpu',
      '--no-pdf-header-footer',
      expect.stringMatching(new RegExp(`^--user-data-dir=${tmpdir}/assess-security-chrome-`)),
      `--print-to-pdf=${job.pdf}`,
      `file://${job.html}`,
    ]);
    expect(call?.timeoutMs).toBeGreaterThan(0);
    expect(readdirSync(tmpdir)).toEqual([]);
  });

  it('reports a browser that exits without the PDF, with the last line of its errors, and removes an earlier PDF', () => {
    const { job, tmpdir } = buildJob();
    writeFileSync(job.pdf, pdfOf(1));

    const result = printPdf(
      job,
      fixedOutcome({ exitCode: 21, stdout: '', stderr: 'first\nFailed to create socket\n' }),
    );

    expect(result).toEqual({ reason: '/bin/chrome exited 21 without writing the PDF: Failed to create socket' });
    expect(existsSync(job.pdf)).toBe(false);
    expect(readdirSync(tmpdir)).toEqual([]);
  });

  it('reports a browser that could not start', () => {
    const { job } = buildJob();

    expect(printPdf(job, fixedOutcome({ spawnError: 'spawn ENOENT' }))).toEqual({
      reason: '/bin/chrome could not start: spawn ENOENT',
    });
  });
});

describe(countPdfPages, () => {
  it('counts the page objects and not the node that lists them, and returns null when it finds none', () => {
    expect(countPdfPages(pdfOf(2))).toBe(2);
    expect(countPdfPages(Buffer.from('%PDF-1.4\n<< /Type /Pages /Count 2 >>\n<< /Type/ObjStm >>'))).toBeNull();
  });
});

// region | Helpers

/** Builds a print job in a scratch directory, with a separate, empty directory for the temporary profile. */
function buildJob(): { job: Parameters<typeof printPdf>[0]; tmpdir: string } {
  const dir = makeScratchDir('pdf-renderer-');
  const tmpdir = makeScratchDir('pdf-renderer-tmp-');
  const html = path.join(dir, 'deliverable.html');
  writeFileSync(html, '<!doctype html><title>t</title>');
  return { job: { browser: '/bin/chrome', html, pdf: path.join(dir, 'deliverable.pdf'), tmpdir }, tmpdir };
}

/** Builds the tool seam of a browser whose every run has the outcome. */
function fixedOutcome(outcome: ToolOutcome): Parameters<typeof printPdf>[1] {
  return { which: () => undefined, runTool: () => outcome };
}

/** Builds the bytes of a PDF with the number of page objects, as Chrome writes them. */
function pdfOf(pages: number): Buffer {
  const objects = Array.from({ length: pages }, () => '<</Type /Page /Parent 1 0 R>>');
  return Buffer.from(['%PDF-1.4', `<</Type /Pages /Count ${pages}>>`, ...objects, '%%EOF'].join('\n'), 'latin1');
}

/** Builds a probe of a machine on which only the files exist, with `CHROME_PATH` as given. */
function probe(files: readonly string[], chromePath?: string): BrowserProbe {
  return { chromePath, exists: (file) => files.includes(file) };
}

// endregion | Helpers

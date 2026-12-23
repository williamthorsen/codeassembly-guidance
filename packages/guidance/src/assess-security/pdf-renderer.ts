/** The printing of a security review's deliverable to PDF by the machine's own Chrome-family browser, headless. */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import type { ToolDependencies } from './tools.ts';

/** What the search for a browser reads from the machine, injected so that tests can supply fixtures. */
export interface BrowserProbe {
  /** The value of `CHROME_PATH`, or undefined when it is unset or empty. */
  chromePath: string | undefined;
  /** Returns whether a file exists at the path. */
  exists(file: string): boolean;
}

/** One print: the browser, the page, the PDF to write, and the directory for the browser's temporary profile. */
export interface PrintJob {
  browser: string;
  html: string;
  pdf: string;
  tmpdir: string;
}

/** A browser that can print the deliverable, or the reason that the machine has none. */
export type ResolvedBrowser = { path: string } | { reason: string };

/** The probe that reads the real environment and filesystem. */
export const realBrowserProbe: BrowserProbe = {
  chromePath: process.env['CHROME_PATH'] === '' ? undefined : process.env['CHROME_PATH'],
  exists: (file) => existsSync(file),
};

/** Counts the page objects of a PDF whose objects are not compressed, as Chrome writes one; null when it finds none. */
export function countPdfPages(pdf: Buffer): number | null {
  const count = pdf.toString('latin1').match(PAGE_OBJECT_PATTERN)?.length ?? 0;
  return count === 0 ? null : count;
}

/**
 * Prints the page to the PDF with the browser, headless, on a temporary profile that it removes afterward, so that the
 * print never touches a profile that a person uses. It replaces an earlier PDF, and returns the PDF's page count, or
 * the reason that the browser did not write one.
 */
export function printPdf(job: PrintJob, dependencies: ToolDependencies): { pages: number | null } | { reason: string } {
  const { browser, html, pdf } = job;
  rmSync(pdf, { force: true });
  const profile = mkdtempSync(path.join(job.tmpdir, 'assess-security-chrome-'));
  try {
    const outcome = dependencies.runTool(
      {
        command: browser,
        args: [
          '--headless',
          '--disable-gpu',
          '--no-pdf-header-footer',
          `--user-data-dir=${profile}`,
          `--print-to-pdf=${pdf}`,
          pathToFileURL(html).href,
        ],
        env: {},
        timeoutMs: PRINT_TIMEOUT_MS,
      },
      path.dirname(html),
    );
    if ('spawnError' in outcome) return { reason: `${browser} could not start: ${outcome.spawnError}` };
    if (outcome.exitCode !== 0 || !existsSync(pdf) || statSync(pdf).size === 0) {
      const lastLine = outcome.stderr.trim().split('\n').at(-1) ?? '';
      const detail = lastLine === '' ? '' : `: ${lastLine}`;
      return { reason: `${browser} exited ${outcome.exitCode} without writing the PDF${detail}` };
    }
    return { pages: countPdfPages(readFileSync(pdf)) };
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

/**
 * Finds the browser that prints the deliverable: the `--chrome` flag's, then `CHROME_PATH`'s, then a Chrome-family
 * application at its macOS path, then one on `PATH`. A flag or a variable that names a missing file is the reason,
 * without a search for another browser.
 */
export function resolveBrowser(
  flag: string | undefined,
  probe: BrowserProbe,
  dependencies: Pick<ToolDependencies, 'which'>,
): ResolvedBrowser {
  for (const [source, named] of [
    ['--chrome', flag],
    ['CHROME_PATH', probe.chromePath],
  ] as const) {
    if (named === undefined) continue;
    return probe.exists(named) ? { path: named } : { reason: `${source} names ${named}, which does not exist` };
  }
  const application = MACOS_APPLICATIONS.find((candidate) => probe.exists(candidate));
  if (application !== undefined) return { path: application };
  for (const command of PATH_COMMANDS) {
    const found = dependencies.which(command);
    if (found !== undefined) return { path: found };
  }
  return { reason: 'no Chrome-family browser was found; install one, set CHROME_PATH, or pass --chrome' };
}

// region | Helpers

/** The Chrome-family applications at their macOS paths, in order of preference. */
const MACOS_APPLICATIONS: readonly string[] = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

/** A page object of a PDF: `/Type /Page`, and not the `/Pages` node that lists them. */
const PAGE_OBJECT_PATTERN = /\/Type\s*\/Page(?![A-Za-z])/g;

/** The commands under which a Chrome-family browser is installed on `PATH`, in order of preference. */
const PATH_COMMANDS: readonly string[] = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];

/** How long a print may take before the browser is stopped, so that a browser that hangs ends the command. */
const PRINT_TIMEOUT_MS = 120_000;

// endregion | Helpers

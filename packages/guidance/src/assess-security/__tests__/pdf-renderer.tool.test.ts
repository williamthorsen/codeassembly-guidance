import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { describe, expect, it } from 'vitest';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { printPdf, realBrowserProbe, resolveBrowser } from '../pdf-renderer.ts';
import { realToolDependencies } from '../tools.ts';

const browser = resolveBrowser(undefined, realBrowserProbe, realToolDependencies);

describe('printPdf with the browser of the machine', () => {
  // A machine without a Chrome-family browser, such as a CI runner, cannot print, and an agent sandbox, which sets
  // `SANDBOX_RUNTIME`, refuses the sockets that the browser creates at start.
  it.skipIf('reason' in browser || process.env['SANDBOX_RUNTIME'] === '1')(
    'prints a page whose forced break gives it two pages',
    () => {
      if ('reason' in browser) throw new Error(browser.reason);
      const dir = makeScratchDir('pdf-print-');
      const html = path.join(dir, 'page.html');
      const pdf = path.join(dir, 'page.pdf');
      writeFileSync(html, '<!doctype html><title>t</title><p>One</p><p style="break-before: page">Two</p>');

      const result = printPdf(
        { browser: browser.path, html, pdf, tmpdir: makeScratchDir('pdf-profile-') },
        realToolDependencies,
      );

      expect(result).toEqual({ pages: 2 });
      expect(readFileSync(pdf).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    },
  );
});

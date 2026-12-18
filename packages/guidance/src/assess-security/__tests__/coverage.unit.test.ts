import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { LENS_REPORTS_DIR } from '../lens-reports.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildLensReport } from '../test-utils/build-lens-report.ts';
import { buildRun } from '../test-utils/build-run.ts';

const FILES = {
  'app/a.ts': 'export const a = 1;\n',
  'app/b.ts': 'export const b = 2;\n',
  'lib/c.ts': 'export const c = 3;\n',
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'img/logo.png': Buffer.from([0x89, 0x50, 0x00, 0x47]),
  'README.md': '# Readme\n',
};

describe('coverage', () => {
  it('groups the unread text files by directory and lists the files outside coverage', () => {
    const runDir = buildRun({
      files: FILES,
      links: { 'app/link.ts': 'a.ts' },
      purpose: 'rehearsal',
      reports: {
        'top10-app': buildLensReport({ filesRead: ['app/a.ts', 'outside/scope.ts'], searchHitsOnly: ['lib/c.ts'] }),
      },
    });

    const result = runCli(['coverage', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toEqual({
      ok: true,
      purpose: 'rehearsal',
      counts: {
        reports: 1,
        readableFiles: 4,
        filesRead: 1,
        unreadFiles: 3,
        excludedFilesByReason: { link: 1, lockfile: 1, binary: 1 },
      },
      complete: false,
      readingDepth: 'full',
      groups: [
        { directory: '.', count: 1 },
        { directory: 'app', count: 1 },
        { directory: 'lib', count: 1 },
      ],
    });
    expect(readRunRecord(runDir).coverage).toMatchObject({
      reports: ['top10-app'],
      groups: [
        { directory: '.', files: ['README.md'] },
        { directory: 'app', files: ['app/b.ts'] },
        { directory: 'lib', files: ['lib/c.ts'] },
      ],
      excluded: [
        { file: 'app/link.ts', reason: 'link' },
        { file: 'img/logo.png', reason: 'binary' },
        { file: 'pnpm-lock.yaml', reason: 'lockfile' },
      ],
    });
  });

  it('reports complete coverage once every report together has read every text file, and replaces the section', () => {
    const runDir = buildRun({
      files: FILES,
      reports: { 'top10-app': buildLensReport({ filesRead: ['app/a.ts', 'app/b.ts'] }) },
    });
    runCli(['coverage', '--run-dir', runDir], buildContext('/nowhere'));
    addLensReport(runDir, 'top10-rest', ['lib/c.ts', 'README.md']);

    const result = runCli(['coverage', '--run-dir', runDir], buildContext('/nowhere'));

    expect(result).toMatchObject({
      ok: true,
      purpose: null,
      counts: { reports: 2, unreadFiles: 0 },
      complete: true,
      groups: [],
    });
    expect(readRunRecord(runDir).coverage?.reports).toEqual(['top10-app', 'top10-rest']);
  });

  it('reports invalid-input for a run directory without any lens report, and for an invalid report', () => {
    expect(runCli(['coverage', '--run-dir', buildRun({ files: FILES })], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
    const invalid = buildRun({ files: FILES, reports: { bad: { ...buildLensReport(), filesRead: 'app/a.ts' } } });
    expect(runCli(['coverage', '--run-dir', invalid], buildContext('/nowhere'))).toMatchObject({
      ok: false,
      error: 'invalid-input',
    });
  });
});

// region | Helpers

/** Adds a lens report that read `filesRead` to an existing run directory. */
function addLensReport(runDir: string, name: string, filesRead: string[]): void {
  writeFileSync(path.join(runDir, LENS_REPORTS_DIR, `${name}.json`), JSON.stringify(buildLensReport({ filesRead })));
}

// endregion | Helpers

import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import type { LensReport } from '../input-schemas.ts';
import { LENS_REPORTS_DIR } from '../lens-reports.ts';
import { appendRecord } from '../records.ts';
import { HELPER } from '../records-seal.ts';
import { updateRunRecord } from '../run-record.ts';
import type { Purpose, ScanResult } from '../schemas.ts';

/** The files, links, lens reports, and saved results from which `buildRun` writes a run directory. */
export interface RunFixture {
  files?: Record<string, Buffer | string>;
  links?: Record<string, string>;
  reports?: Record<string, LensReport | Record<string, unknown>>;
  results?: Record<string, ScanResult[]>;
  purpose?: Purpose;
  /** The sealed run that the run follows up, which its manifest names. */
  predecessor?: string;
}

/**
 * Writes an exported tree and a run directory whose record has that export, with each lens report under `lenses/`,
 * each tool's results as a baseline tool that ran, and the run's manifest in `records.jsonl`, naming the fixture's
 * predecessor. Returns the run directory.
 */
export function buildRun(fixture: RunFixture): string {
  const scratch = makeScratchDir('security-run-');
  const out = path.join(scratch, 'tree');
  const runDir = path.join(scratch, 'run');
  const contents = Object.entries(fixture.files ?? {});
  const links = Object.entries(fixture.links ?? {});
  for (const [file, content] of contents) {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    writeFileSync(path.join(out, file), content);
  }
  for (const [file, target] of links) {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    symlinkSync(target, path.join(out, file));
  }
  const files = [...contents, ...links].map(([file]) => file).toSorted();
  mkdirSync(path.join(runDir, LENS_REPORTS_DIR), { recursive: true });
  const reports = Object.entries(fixture.reports ?? {});
  for (const [name, report] of reports) {
    writeFileSync(path.join(runDir, LENS_REPORTS_DIR, `${name}.json`), JSON.stringify(report));
  }
  mkdirSync(path.join(runDir, 'baseline'), { recursive: true });
  const tools = Object.entries(fixture.results ?? {}).map(([tool, results]) => {
    const output = `baseline/${tool}.json`;
    writeFileSync(path.join(runDir, output), JSON.stringify({ tool, results }));
    return {
      name: tool,
      version: null,
      route: null,
      commands: [],
      status: 'ran' as const,
      reason: null,
      detail: null,
      counts: { results: results.length },
      output,
    };
  });
  updateRunRecord(runDir, (record) => ({
    ...record,
    ...(fixture.purpose !== undefined && { purpose: fixture.purpose }),
    export: { commit: 'a'.repeat(40), root: '/repo', scope: ['.'], exclude: [], out, files },
    ...(tools.length > 0 && { baseline: { tools } }),
  }));
  appendRecord(
    runDir,
    {
      type: 'run',
      by: HELPER,
      commit: 'a'.repeat(40),
      scope: ['.'],
      exclude: [],
      predecessor: fixture.predecessor ?? null,
    },
    new Date('2026-01-01T00:00:00.000Z'),
  );
  return runDir;
}

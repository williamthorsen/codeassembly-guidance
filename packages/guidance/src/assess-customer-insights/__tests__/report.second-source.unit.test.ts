import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { renderReport } from '../report.ts';
import type { SecondSource } from '../schemas.ts';
import { confirmFindings, makeTwoSourceRun, SUPPORTING_AGGREGATE } from '../test-utils/two-source-run.ts';

const DATA = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights');
const BRIEF = path.join(DATA, 'brief.md');
const TEMPLATE = path.join(DATA, 'report-templates/default.md');
const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('renderReport with second-source results', () => {
  it("states a ranked finding's second-source result among its details", () => {
    const report = render(makeReportableRun(SUPPORTING_AGGREGATE));

    expect(report).toContain(
      '- **Second source**: supports, by feature-area billing: app-dump FA-1-01 (invoices-corrected).',
    );
  });

  it.each([
    ['argument', { ...SUPPORTING_AGGREGATE, argument: 'Confirmed by marigold@example.org.' }],
    ['value', { ...SUPPORTING_AGGREGATE, dimension: 'plan', value: 'marigold@example.org' }],
  ] as const)('refuses a second-source %s that contains an email', (_field, secondSource) => {
    const runDir = makeReportableRun(secondSource);

    expect(() => render(runDir)).toThrow(expect.objectContaining({ code: 'personal-data' }));
  });
});

// region | Helpers

/** Creates a two-source run whose one finding has that second-source result and is confirmed. */
function makeReportableRun(secondSource: SecondSource): string {
  const runDir = makeTwoSourceRun({ 'PN-F01': secondSource });
  confirmFindings(runDir, ['PN-F01']);
  return runDir;
}

/** Renders the run's report with the default template and returns its text. */
function render(runDir: string): string {
  return readFileSync(renderReport({ runDir, templatePath: TEMPLATE, briefPath: BRIEF, now: NOW }).path, 'utf8');
}

// endregion | Helpers

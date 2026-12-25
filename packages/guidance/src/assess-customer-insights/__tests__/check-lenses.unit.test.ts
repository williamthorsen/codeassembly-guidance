import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkLenses } from '../check-lenses.ts';
import { writeCoverage } from '../coverage.ts';
import { writeJsonFile } from '../run-files.ts';
import { makeRunDir } from '../test-utils/run-fixture.ts';

// The fixture's only source is a billing relay, to which the routing sends RC02 and does not send FA01, an entry of
// the application domain.
const BRIEF = path.join(import.meta.dirname, '../../../content/skills/_data/customer-insights/brief.md');

describe(checkLenses, () => {
  it('lists an untested entry that the run routed to a source, and counts one that it did not', () => {
    const runDir = makeRunWithLenses();
    writeLens(runDir, 'retention-and-churn', 'Retention and churn', [
      { entry: 'RC02', missing: 'Paying accounts per plan and month.' },
    ]);
    writeLens(runDir, 'feature-adoption', 'Feature adoption', [{ entry: 'FA01', missing: 'Use per feature area.' }]);

    expect(checkLenses(runDir)).toEqual({
      untestable: [{ lens: 'Retention and churn', entry: 'RC02', missing: 'Paying accounts per plan and month.' }],
      uncovered: 1,
    });
  });

  it('reports nothing for lens files without untested entries', () => {
    const runDir = makeRunWithLenses();
    writeJsonFile(path.join(runDir, 'lenses', 'retention-and-churn.json'), {
      lens: 'Retention and churn',
      findings: [],
    });

    expect(checkLenses(runDir)).toEqual({ untestable: [], uncovered: 0 });
  });

  it("refuses an untested entry that the run's lenses do not contain", () => {
    const runDir = makeRunWithLenses();
    writeLens(runDir, 'segments', 'Segments', [{ entry: 'SG01', missing: 'Accounts per segment.' }]);

    expect(() => checkLenses(runDir)).toThrow(
      expect.objectContaining({ code: 'invalid-input', message: expect.stringContaining('SG01') }),
    );
  });

  it('refuses a run without a coverage', () => {
    expect(() => checkLenses(makeRunDir())).toThrow(expect.objectContaining({ code: 'missing-coverage' }));
  });
});

// region | Helpers

/** Creates a run that reads the retention and the feature-adoption lenses, and writes its coverage. */
function makeRunWithLenses(): string {
  const runDir = makeRunDir();
  const inputsPath = path.join(runDir, 'inputs.md');
  writeFileSync(
    inputsPath,
    readFileSync(inputsPath, 'utf8').replace(
      'lenses/retention-and-churn.md',
      'lenses/retention-and-churn.md, lenses/feature-adoption.md',
    ),
  );
  writeCoverage({ runDir, briefPath: BRIEF });
  return runDir;
}

/** Writes a lens file without findings that lists the given entries as untested. */
function writeLens(
  runDir: string,
  slug: string,
  lens: string,
  untested: Array<{ entry: string; missing: string }>,
): void {
  writeJsonFile(path.join(runDir, 'lenses', `${slug}.json`), { lens, findings: [], untested });
}

// endregion | Helpers

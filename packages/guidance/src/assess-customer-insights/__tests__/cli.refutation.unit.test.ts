import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runCli } from '../cli.ts';
import { makeTwoSourceRun, SUPPORTING_AGGREGATE } from '../test-utils/two-source-run.ts';

describe('runCli check-refutation', () => {
  it('reports the findings and the second-source results of each kind', async () => {
    const runDir = makeTwoSourceRun({ 'PN-F01': SUPPORTING_AGGREGATE });
    const context = { root: path.dirname(runDir), now: () => new Date('2026-12-18T12:00:00.000Z') };

    expect(await runCli(['check-refutation', '--run-dir', 'run'], context)).toEqual({
      ok: true,
      findings: 1,
      supports: 1,
      contradicts: 0,
      cannotTest: 0,
    });
  });
});

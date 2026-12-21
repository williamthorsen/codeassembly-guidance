import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { disposeOnTestFinished } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it } from 'vitest';

import type { HarnessAdapter, TrialContext, TrialOutcome } from '../../adapters/adapter.ts';
import { RunError, runScenarioSet } from '../run.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const SCENARIOS_DIR = path.join(import.meta.dirname, 'fixtures', 'replay-set');

// Each run deploys the library at `HEAD`, which takes several seconds.
describe(runScenarioSet, { timeout: 180_000 }, () => {
  it('reports pass counts, failure records with scrubbed evidence, the summed cost, and the first harness version', async () => {
    const { dir: outputDir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-run-' }));
    let trialNumber = 0;
    const adapter = makePromptAdapter(() => {
      trialNumber++;
      return { ...COMPLETED, harnessVersion: `v${trialNumber}` };
    });

    const report = await runScenarioSet({ ...options(adapter, outputDir), trials: 2 });

    expect(report).toMatchObject({
      set: 'create-ticket',
      adapter: 'fake',
      harnessVersion: 'v1',
      ref: 'HEAD',
      models: ['fake-model'],
      costUsd: 0.4938,
    });
    expect(report.scenarios.map(({ name, trials, passed }) => ({ name, trials, passed }))).toEqual([
      { name: 'creates-issue', trials: 2, passed: 2 },
      { name: 'unmatched-call', trials: 2, passed: 0 },
    ]);
    const failure = report.scenarios[1]?.failures[0];
    expect(failure).toMatchObject({
      trial: 1,
      dir: path.join('trials', 'unmatched-call', '1'),
      endReason: 'completed',
    });
    expect(failure?.failedChecks).toEqual([
      {
        check: 'every stubbed call matched a rule',
        evidence: 'unmatched: gh issue view 7 --body-file {work}/trial/tmp/body.md',
      },
    ]);
  });

  it('stops the run when the first trial fails in the harness', async () => {
    const { dir: outputDir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-run-' }));
    const adapter = makePromptAdapter(() => ({ ...COMPLETED, endReason: 'harness-error', error: 'not signed in' }));

    await expect(runScenarioSet(options(adapter, outputDir))).rejects.toThrow(
      new RunError('the first trial failed in the harness: not signed in'),
    );
  });

  it('rejects an unknown scenario name as a usage error before deploying', async () => {
    const { dir: outputDir } = disposeOnTestFinished(createTempTree({}, { prefix: 'skill-replay-run-' }));

    const run = runScenarioSet({
      ...options(
        makePromptAdapter(() => COMPLETED),
        outputDir,
      ),
      only: ['no-such'],
    });

    await expect(run).rejects.toMatchObject({ message: 'unknown scenario: no-such', isUsageError: true });
  });
});

// region | Helpers

const COMPLETED: TrialOutcome = {
  finalText: 'done',
  endReason: 'completed',
  turns: 1,
  model: 'fake-model',
  costUsd: 0.123_45,
};

/** Returns an adapter that runs each trial's prompt as one command in the trial shell and reports `outcome()`. */
function makePromptAdapter(outcome: () => TrialOutcome): HarnessAdapter {
  return {
    name: 'fake',
    codeassemblyHarness: 'claude',
    prepare: () => Promise.resolve(),
    run: (trial: TrialContext) => {
      spawnSync(trial.shellPath, [trial.prompt], { cwd: trial.repoDir, stdio: 'ignore' });
      return Promise.resolve(outcome());
    },
  };
}

/** Returns the run options shared by the tests. */
function options(adapter: HarnessAdapter, outputDir: string): Parameters<typeof runScenarioSet>[0] {
  return {
    repoRoot: REPO_ROOT,
    ref: 'HEAD',
    scenariosDir: SCENARIOS_DIR,
    only: [],
    adapter,
    outputDir,
    onProgress: () => {},
  };
}

// endregion | Helpers

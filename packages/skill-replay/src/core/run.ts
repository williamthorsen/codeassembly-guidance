import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { HarnessAdapter, TrialContext, TrialOutcome } from '../adapters/adapter.ts';
import { withoutTerminalIntegrations } from './agent-env.ts';
import { evaluateTrial } from './assert.ts';
import { readCallLog } from './call-log.ts';
import { deploy, type Deployment, restoreHome } from './deploy.ts';
import { DEFAULT_ALLOWLIST, installStubs, linkAllowlist, resolveBash, writeStubRules } from './install-stubs.ts';
import { type Report, type ScenarioResult, scrubPaths } from './report.ts';
import { ALWAYS_STUBBED, loadScenarioSet, type Scenario } from './scenario.ts';
import { createScratchRepo } from './scratch-repo.ts';
import { writeTrialShell } from './trial-shell.ts';

/** What one run of a scenario set needs. */
export interface RunOptions {
  repoRoot: string;
  ref: string;
  scenariosDir: string;
  /** The scenarios to run, by name; all of them when empty. */
  only: ReadonlyArray<string>;
  /** Trials per scenario, overriding each scenario's own count. */
  trials?: number | undefined;
  adapter: HarnessAdapter;
  model?: string | undefined;
  /** Directory for each trial's raw output; the report names trial directories relative to it. */
  outputDir: string;
  /** Receives one line per completed step. */
  onProgress: (line: string) => void;
}

/** Reports a run that could not proceed: bad input, an unusable environment, or a harness that fails at once. */
export class RunError extends Error {
  override name = 'RunError';
  readonly isUsageError: boolean;

  /** Takes the message and whether the cause is the caller's input, which the CLI reports as a usage error. */
  constructor(message: string, isUsageError = false) {
    super(message);
    this.isUsageError = isUsageError;
  }
}

/**
 * Runs a scenario set against the library at a ref: deploys the reference environment once, runs each scenario's
 * trials one at a time from a restored `HOME`, and returns the report.
 */
export async function runScenarioSet(options: RunOptions): Promise<Report> {
  const set = loadScenarioSet(options.scenariosDir);
  const unknown = options.only.filter((name) => set.scenarios.every((scenario) => scenario.name !== name));
  if (unknown.length > 0) throw new RunError(`unknown scenario: ${unknown.join(', ')}`, true);
  const scenarios = set.scenarios.filter(
    (scenario) => options.only.length === 0 || options.only.includes(scenario.name),
  );

  const searchPath = withoutTerminalIntegrations(process.env)['PATH'] ?? '';
  const bashPath = resolveBash(searchPath);
  if (bashPath === undefined) throw new RunError('the trial shell needs bash 4 or later on PATH');
  const nodePath = process.execPath;
  const workDir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'skill-replay-')));
  const startedAt = new Date().toISOString();
  mkdirSync(options.outputDir, { recursive: true });

  try {
    const deployment = deploy({
      repoRoot: options.repoRoot,
      ref: options.ref,
      skill: set.skill,
      collections: set.collections,
      harness: options.adapter.codeassemblyHarness,
      workDir,
      nodePath,
    });
    options.onProgress(`deployed ${set.skill} at ${options.ref} (${deployment.sha.slice(0, 8)})`);

    const stubDir = path.join(workDir, 'bin', 'stubs');
    const allowDir = path.join(workDir, 'bin', 'allow');
    installStubs(stubDir, new Set([...ALWAYS_STUBBED, ...scenarios.flatMap((s) => Object.keys(s.stubs))]), nodePath);
    const allowlist = linkAllowlist(allowDir, [...DEFAULT_ALLOWLIST, ...set.allow], searchPath, nodePath);
    if (allowlist.skipped.length > 0) options.onProgress(`not on this machine: ${allowlist.skipped.join(', ')}`);

    const roots: Array<[string, string]> = [
      [deployment.home, '~'],
      [workDir, '{work}'],
      [realpathSync(options.outputDir), '.'],
      [path.resolve(options.outputDir), '.'],
      [os.homedir(), '{home}'],
      [realpathSync(os.tmpdir()), '{tmp}'],
    ];
    const environment = { deployment, workDir, stubDir, allowDir, bashPath, nodePath, roots };
    const results: ScenarioResult[] = [];
    const models = new Set<string>();
    let costUsd: number | undefined;
    let harnessVersion: string | undefined;
    let isFirstTrial = true;

    for (const scenario of scenarios) {
      const trialCount = options.trials ?? scenario.trials;
      const result: ScenarioResult = { name: scenario.name, trials: trialCount, passed: 0, failures: [] };
      for (let trial = 1; trial <= trialCount; trial++) {
        const { outcome, failedChecks, dir } = await runTrial(scenario, trial, options, environment);
        if (isFirstTrial && outcome.endReason === 'harness-error') {
          throw new RunError(`the first trial failed in the harness: ${outcome.error ?? 'no detail reported'}`);
        }
        isFirstTrial = false;
        if (outcome.model !== undefined) models.add(outcome.model);
        if (outcome.costUsd !== undefined) costUsd = (costUsd ?? 0) + outcome.costUsd;
        harnessVersion ??= outcome.harnessVersion;
        const label = `${set.skill}/${scenario.name} (trial ${trial}/${trialCount})`;
        if (failedChecks.length === 0) {
          result.passed++;
          options.onProgress(`${label}: passed`);
        } else {
          result.failures.push({ trial, dir, endReason: outcome.endReason, turns: outcome.turns, failedChecks });
          options.onProgress(`${label}: failed: ${failedChecks[0]?.check ?? ''}`);
        }
      }
      results.push(result);
    }

    return {
      schemaVersion: 1,
      set: set.skill,
      adapter: options.adapter.name,
      ...(harnessVersion !== undefined && { harnessVersion }),
      ref: options.ref,
      sha: deployment.sha,
      models: [...models].toSorted(),
      ...(costUsd !== undefined && { costUsd: Math.round(costUsd * 10_000) / 10_000 }),
      startedAt,
      scenarios: results,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

// region | Helpers

/** The parts of a run's environment that every trial shares. */
interface RunEnvironment {
  deployment: Deployment;
  workDir: string;
  stubDir: string;
  allowDir: string;
  bashPath: string;
  nodePath: string;
  roots: ReadonlyArray<readonly [string, string]>;
}

/** Runs one trial from a restored `HOME` and a fresh repository, and returns its outcome and its failed checks. */
async function runTrial(
  scenario: Scenario,
  trial: number,
  options: RunOptions,
  environment: RunEnvironment,
): Promise<{ outcome: TrialOutcome; failedChecks: Array<{ check: string; evidence: string }>; dir: string }> {
  const { deployment } = environment;
  restoreHome(deployment);
  const trialWork = path.join(environment.workDir, 'trial');
  rmSync(trialWork, { recursive: true, force: true });
  const tmpDir = path.join(trialWork, 'tmp');
  mkdirSync(tmpDir, { recursive: true });
  const dir = path.join('trials', scenario.name, String(trial));
  const trialDir = path.join(options.outputDir, dir);
  rmSync(trialDir, { recursive: true, force: true });
  mkdirSync(trialDir, { recursive: true });

  const repoDir = path.join(trialWork, 'repo');
  createScratchRepo(repoDir, scenario.repo);
  const rulesPath = path.join(trialDir, 'rules.json');
  const logPath = path.join(trialDir, 'calls.jsonl');
  writeStubRules(rulesPath, scenario);
  const shellPath = writeTrialShell({
    dir: trialWork,
    home: deployment.home,
    stubDir: environment.stubDir,
    allowDir: environment.allowDir,
    tmpDir,
    logPath,
    rulesPath,
    statePath: path.join(trialWork, 'state.json'),
    commandLogPath: path.join(trialDir, 'commands.log'),
    nodePath: environment.nodePath,
    bashPath: environment.bashPath,
  });

  const context: TrialContext = {
    repoDir,
    home: deployment.home,
    shellPath,
    bashPath: environment.bashPath,
    prompt: scenario.prompt,
    trialDir,
    model: options.model,
  };
  await options.adapter.prepare(context);
  const outcome = await options.adapter.run(context, {
    maxTurns: scenario.maxTurns,
    timeoutSeconds: scenario.timeoutSeconds,
  });

  const checks = evaluateTrial(scenario.assertions, {
    records: readCallLog(logPath),
    home: deployment.home,
    finalText: outcome.finalText,
    endReason: outcome.endReason,
  });
  const artifacts = path.join(deployment.home, 'ai-artifacts');
  if (existsSync(artifacts)) cpSync(artifacts, path.join(trialDir, 'ai-artifacts'), { recursive: true });
  writeFileSync(path.join(trialDir, 'outcome.json'), `${JSON.stringify({ outcome, checks }, undefined, 2)}\n`);

  const failedChecks = checks
    .filter((check) => !check.passed)
    .map(({ check, evidence }) => ({
      check: scrubPaths(check, environment.roots),
      evidence: scrubPaths(evidence, environment.roots),
    }));
  return { outcome, failedChecks, dir };
}

// endregion | Helpers

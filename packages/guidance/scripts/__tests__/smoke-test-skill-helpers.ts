/**
 * Post-build smoke test: Build every skill helper bundle and run each `.mjs` under `node`, asserting it exits 0 and
 * prints valid JSON to stdout. A bundle listed in `smokeTests` runs with its paired invocation: specific args, piped
 * stdin, and a structural assertion; a bundle without one is exercised without args and with empty stdin (the
 * deterministic, side-effect-free baseline).
 *
 * Unit tests run the TypeScript source through vitest and never exercise the bundled artifact. The bundle is built with
 * a `createRequire` banner, the `format: 'esm'` option, and the `conditions: ['source']` resolution setting; a
 * regression to any of them would crash the installed helper at load time, undetected by the unit suite.
 * This test runs the built bundle exactly as an installed skill would.
 *
 * The bundles are built into a temporary copy of the content tree, so a test run leaves the tracked bundles under
 * `content/` as they were committed and the drift check keeps a comparison to make. The copy contains the tree's other
 * files because a helper resolves its data relative to its own location, the way an installed skill directory does.
 * The copy omits `work-types.json`: A helper inlines the taxonomy from the change-grammar package at build time, and a
 * bundle that reads it from disk instead fails.
 * Beside the copy, a `src` link to the package's source lets the manifest's `../src/` entries resolve unchanged.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { makeAnalyzePerformanceSmokeTest } from '../test-utils/make-analyze-performance-smoke-test.ts';
import { makeAssessCodeHealthSmokeTest } from '../test-utils/make-assess-code-health-smoke-test.ts';
import { makeAssessCustomerInsightsSmokeTest } from '../test-utils/make-assess-customer-insights-smoke-test.ts';
import { makeAssessSecuritySmokeTest } from '../test-utils/make-assess-security-smoke-test.ts';
import { makeAssessUsabilitySmokeTest } from '../test-utils/make-assess-usability-smoke-test.ts';
import {
  makeAssessmentRunsRankSmokeTest,
  makeAssessmentRunsSmokeTest,
} from '../test-utils/make-assessment-runs-smoke-test.ts';
import { makeCaptureEventSmokeTest } from '../test-utils/make-capture-event-smoke-test.ts';
import { makeCheckBranchCurrencySmokeTest } from '../test-utils/make-check-branch-currency-smoke-test.ts';
import { makeCheckProseSmokeTest } from '../test-utils/make-check-prose-smoke-test.ts';
import { makeCheckPublicReferencesSmokeTest } from '../test-utils/make-check-public-references-smoke-test.ts';
import { makeCondenseBranchSmokeTest } from '../test-utils/make-condense-branch-smoke-test.ts';
import { makeCreateGhTicketSmokeTest } from '../test-utils/make-create-gh-ticket-smoke-test.ts';
import { makeCurateFeedbackSmokeTest } from '../test-utils/make-curate-feedback-smoke-test.ts';
import { makeDeriveSessionContextSmokeTest } from '../test-utils/make-derive-session-context-smoke-test.ts';
import { makeDescribeChangeSmokeTest } from '../test-utils/make-describe-change-smoke-test.ts';
import { makeFeedbackMemoriesSmokeTest } from '../test-utils/make-feedback-memories-smoke-test.ts';
import { makeGroomBacklogSmokeTest } from '../test-utils/make-groom-backlog-smoke-test.ts';
import { makeImplementationOrderSmokeTest } from '../test-utils/make-implementation-order-smoke-test.ts';
import { makeIndexPrototypesSmokeTest } from '../test-utils/make-index-prototypes-smoke-test.ts';
import { makeKbCurateSmokeTest } from '../test-utils/make-kb-curate-smoke-test.ts';
import { makeKbEditSmokeTest } from '../test-utils/make-kb-edit-smoke-test.ts';
import { makeKbRetrieveEventsSmokeTest } from '../test-utils/make-kb-retrieve-events-smoke-test.ts';
import { makeKbUpdateEventsSmokeTest } from '../test-utils/make-kb-update-events-smoke-test.ts';
import { makeLessonClustersSmokeTest } from '../test-utils/make-lesson-clusters-smoke-test.ts';
import { makeListDirectiveSkillsSmokeTest } from '../test-utils/make-list-directive-skills-smoke-test.ts';
import { makeManageJiraTicketSmokeTest } from '../test-utils/make-manage-jira-ticket-smoke-test.ts';
import { makeMergeGhPrSmokeTest } from '../test-utils/make-merge-gh-pr-smoke-test.ts';
import { makePullFromBacklogSmokeTest } from '../test-utils/make-pull-from-backlog-smoke-test.ts';
import { makeRecordExternalOperationSmokeTest } from '../test-utils/make-record-external-operation-smoke-test.ts';
import { makeResolveReviewRunSmokeTest } from '../test-utils/make-resolve-review-run-smoke-test.ts';
import { makeResolveTicketTargetSmokeTest } from '../test-utils/make-resolve-ticket-target-smoke-test.ts';
import { makeReviseProseProbeSmokeTest } from '../test-utils/make-revise-prose-probe-smoke-test.ts';
import { makeReviseProseSmokeTest } from '../test-utils/make-revise-prose-smoke-test.ts';
import { makeSelectLedeExemplarsSmokeTest } from '../test-utils/make-select-lede-exemplars-smoke-test.ts';
import { makeSelectPrTicketSmokeTest } from '../test-utils/make-select-pr-ticket-smoke-test.ts';
import { makeStreamlineGuidanceProbeSmokeTest } from '../test-utils/make-streamline-guidance-probe-smoke-test.ts';
import { makeStreamlineGuidanceSmokeTest } from '../test-utils/make-streamline-guidance-smoke-test.ts';
import { makeTriageFeedbackSmokeTest } from '../test-utils/make-triage-feedback-smoke-test.ts';
import { makeTriageSpikeFindingsSmokeTest } from '../test-utils/make-triage-spike-findings-smoke-test.ts';
import { makeUpdateJiraTicketSmokeTest } from '../test-utils/make-update-jira-ticket-smoke-test.ts';
import { makeValidatePreferencesSmokeTest } from '../test-utils/make-validate-preferences-smoke-test.ts';
import { readHelperTargets } from '../test-utils/read-helper-targets.ts';
import { disposeSmokeScratchDirs, makeSmokeScratchDir } from '../test-utils/smoke-scratch.ts';
import type { SmokeTestInvocation } from '../test-utils/smoke-test-invocation.ts';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const contentRoot = path.join(packageRoot, 'content');

try {
  await runSmokeTests();
} finally {
  disposeSmokeScratchDirs();
}

/**
 * Builds every bundle into a scratch copy of the content tree and runs each one, setting a failing exit code when any
 * smoke test fails.
 */
async function runSmokeTests(): Promise<void> {
  const smokeTests = buildSmokeTests();
  const targets = await readHelperTargets(contentRoot);

  // Fail loudly if a pairing no longer matches a bundle, rather than silently never running it.
  const knownEntries = new Set(targets.map((target) => target.entry));
  for (const entry of Object.keys(smokeTests)) {
    if (!knownEntries.has(entry)) {
      throw new Error(`smokeTests references unknown bundle entry: ${entry}`);
    }
  }

  const scratchRoot = makeSmokeScratchDir('skill-helper-smoke-');
  const bundleRoot = path.join(scratchRoot, 'content');
  fs.cpSync(contentRoot, bundleRoot, {
    filter: (source) => !source.endsWith('.mjs') && path.basename(source) !== 'work-types.json',
    recursive: true,
  });
  fs.symlinkSync(path.join(packageRoot, 'src'), path.join(scratchRoot, 'src'));
  const build = spawnSync('codeassembly', ['bundle-helpers', '--content', bundleRoot], { stdio: 'inherit' });
  if (build.status !== 0) {
    throw new Error(`codeassembly bundle-helpers exited with ${build.status ?? build.signal}`);
  }

  let failed = false;
  for (const target of targets) {
    for (const invocation of [smokeTests[target.entry] ?? {}].flat()) {
      const name = invocation.label === undefined ? target.out : `${target.out} (${invocation.label})`;
      try {
        const stdout = await runBundle(path.join(bundleRoot, target.out), invocation);
        const parsed: unknown = JSON.parse(stdout);
        invocation.assertResult?.(parsed);
        console.info(`Smoke test passed: ${name} exits 0 with valid JSON.`);
      } catch (error) {
        failed = true;
        const message = describeError(error);
        console.error(`Smoke test failed for ${name}: ${message}`);
      }
    }
  }

  if (failed) {
    process.exitCode = 1;
  }
}

// region | Helpers

/**
 * Returns the invocations of each bundle that needs a non-default smoke run, keyed by its `entry` as the content
 * manifest writes it; a bundle absent here runs without args and with empty stdin. A bundle that writes a `kb` store
 * runs once per store layout. The builders run here, and not on import of the utilities module, so building a bundle
 * never triggers fixture setup.
 */
function buildSmokeTests(): Record<string, SmokeTestInvocation | readonly SmokeTestInvocation[]> {
  return {
    '../src/analyze-performance/cli.ts': makeAnalyzePerformanceSmokeTest(),
    '../src/assess-code-health/cli.ts': makeAssessCodeHealthSmokeTest(),
    '../src/assess-customer-insights/cli.ts': makeAssessCustomerInsightsSmokeTest(),
    '../src/assess-security/cli.ts': makeAssessSecuritySmokeTest(),
    '../src/assess-usability/cli.ts': makeAssessUsabilitySmokeTest(),
    '../src/assessment-runs/cli.ts': [makeAssessmentRunsSmokeTest(), makeAssessmentRunsRankSmokeTest()],
    '../src/capture-event/cli.ts': [makeCaptureEventSmokeTest('legacy'), makeCaptureEventSmokeTest('memex')],
    '../src/check-branch-currency/cli.ts': makeCheckBranchCurrencySmokeTest(),
    '../src/check-prose/cli.ts': makeCheckProseSmokeTest(),
    '../src/check-public-references/cli.ts': makeCheckPublicReferencesSmokeTest(),
    '../src/condense-branch/cli.ts': makeCondenseBranchSmokeTest(),
    '../src/create-gh-ticket/cli.ts': makeCreateGhTicketSmokeTest(),
    '../src/curate-feedback/cli.ts': makeCurateFeedbackSmokeTest(),
    '../src/derive-session-context/cli.ts': makeDeriveSessionContextSmokeTest(),
    '../src/describe-change/cli.ts': makeDescribeChangeSmokeTest(),
    '../src/feedback-memories/cli.ts': makeFeedbackMemoriesSmokeTest(),
    '../src/groom-backlog/cli.ts': makeGroomBacklogSmokeTest(),
    '../src/index-prototypes/cli.ts': makeIndexPrototypesSmokeTest(),
    '../src/kb-curate/cli.ts': makeKbCurateSmokeTest(),
    '../src/kb-edit/cli.ts': makeKbEditSmokeTest(),
    '../src/kb-retrieve-events/cli.ts': makeKbRetrieveEventsSmokeTest(),
    '../src/kb-update-events/cli.ts': [makeKbUpdateEventsSmokeTest('legacy'), makeKbUpdateEventsSmokeTest('memex')],
    '../src/lesson-clusters/cli.ts': makeLessonClustersSmokeTest(),
    '../src/implementation-order/cli.ts': makeImplementationOrderSmokeTest(),
    '../src/list-directive-skills/cli.ts': makeListDirectiveSkillsSmokeTest(),
    '../src/manage-jira-ticket/cli.ts': makeManageJiraTicketSmokeTest(),
    '../src/merge-gh-pr/cli.ts': makeMergeGhPrSmokeTest(),
    '../src/pull-from-backlog/cli.ts': makePullFromBacklogSmokeTest(),
    '../src/record-external-operation/cli.ts': makeRecordExternalOperationSmokeTest(),
    '../src/resolve-review-run/cli.ts': makeResolveReviewRunSmokeTest(),
    '../src/resolve-ticket-target/cli.ts': makeResolveTicketTargetSmokeTest(),
    '../src/revise-prose/cli.ts': [makeReviseProseSmokeTest(), makeReviseProseProbeSmokeTest()],
    '../src/select-lede-exemplars/cli.ts': makeSelectLedeExemplarsSmokeTest(),
    '../src/select-pr-ticket/cli.ts': makeSelectPrTicketSmokeTest(),
    '../src/streamline-guidance/cli.ts': [makeStreamlineGuidanceSmokeTest(), makeStreamlineGuidanceProbeSmokeTest()],
    '../src/triage-feedback/cli.ts': makeTriageFeedbackSmokeTest(),
    '../src/triage-spike-findings/cli.ts': makeTriageSpikeFindingsSmokeTest(),
    '../src/update-jira-ticket/cli.ts': makeUpdateJiraTicketSmokeTest(),
    '../src/validate-preferences/cli.ts': makeValidatePreferencesSmokeTest(),
  };
}

/** Runs the bundle at `bundlePath` under node with `invocation`, returning its stdout. Throws on non-zero exit. */
async function runBundle(bundlePath: string, invocation: SmokeTestInvocation): Promise<string> {
  const args = invocation.args ?? [];

  return new Promise<string>((resolve, reject) => {
    const spawnOptions: { cwd?: string; env?: NodeJS.ProcessEnv } = {
      ...(invocation.cwd !== undefined && { cwd: invocation.cwd }),
      ...(invocation.env !== undefined && { env: invocation.env }),
    };
    const child = spawn(process.execPath, [bundlePath, ...args], spawnOptions);
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      if (code !== 0) {
        reject(new Error(`exited with code ${code}; stderr: ${stderr.trim()}`));
        return;
      }
      resolve(stdout);
    });

    if (invocation.stdin !== undefined) {
      child.stdin.write(invocation.stdin);
    }
    child.stdin.end();
  });
}

// endregion | Helpers

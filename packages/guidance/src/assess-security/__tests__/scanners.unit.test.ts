import { writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { isRecord } from '../../lib/type-guards.ts';
import { makeScratchDir } from '../../test-utils/make-scratch-dir.ts';
import { gitleaksScanner, projectGitleaks } from '../scanners/gitleaks.ts';
import { projectHadolint } from '../scanners/hadolint.ts';
import { projectOsv } from '../scanners/osv.ts';
import { projectSemgrep } from '../scanners/semgrep.ts';
import {
  buildScanContext,
  FIXTURE_TREE,
  PLANTED_VALUES,
  readFixture,
  readSemgrepWithLines,
} from '../test-utils/scanner-fixtures.ts';
import type { Invocation, ToolRoute } from '../tools.ts';

const LOCAL_ROUTES: ToolRoute[] = [
  { kind: 'local', command: '/bin/gitleaks', source: 'path' },
  { kind: 'runner', command: 'mise', prefix: ['x', 'gitleaks@8.30.1', '--', 'gitleaks'], release: '8.30.1' },
];

describe('projectGitleaks', () => {
  it('keeps the rule and location of a tree hit, relative to the tree', () => {
    const findings = projectGitleaks(readFixture('gitleaks-8.30.1-dir.json'), 'tree', buildScanContext({}));

    expect(findings).toEqual([
      expect.objectContaining({
        tool: 'gitleaks',
        rule: 'generic-api-key',
        file: 'app/config.js',
        startLine: 1,
        commit: null,
        detail: 'tree',
        disposition: 'lead',
        reference: 'app/config.js:generic-api-key:1',
      }),
    ]);
  });

  it('marks a history hit outside the scope as out of scope and keeps each commit', () => {
    const findings = projectGitleaks(readFixture('gitleaks-8.30.1-git.json'), 'history', buildScanContext({}));

    expect(findings.map(({ file, commit, disposition }) => ({ file, commit: commit?.length, disposition }))).toEqual([
      { file: 'ops/old.conf', commit: 40, disposition: 'out-of-scope' },
      { file: 'app/config.js', commit: 40, disposition: 'lead' },
    ]);
  });

  it('marks a history hit that matches an exclusion as out of scope', () => {
    const context = buildScanContext({}, { exclude: ['app/config.js'] });

    const findings = projectGitleaks(readFixture('gitleaks-8.30.1-git.json'), 'history', context);

    expect(findings.every((finding) => finding.disposition === 'out-of-scope')).toBe(true);
  });

  it('drops the secret, the match, and the commit author, email, and message', () => {
    const context = buildScanContext({});
    const output = JSON.stringify([
      ...projectGitleaks(readFixture('gitleaks-8.30.1-dir.json'), 'tree', context),
      ...projectGitleaks(readFixture('gitleaks-8.30.1-git.json'), 'history', context),
    ]);

    for (const value of PLANTED_VALUES) expect(output).not.toContain(value);
    expect(output).not.toContain('REDACTED');
  });

  it('keeps a null commit with the reason when gitleaks reports none, without asking git', () => {
    const [finding] = projectGitleaks([buildHistoryHit({ Commit: '' })], 'history', buildScanContext({}));

    expect(finding).toMatchObject({ commit: null, detail: 'history; gitleaks reported no commit' });
  });
});

describe('gitleaksScanner', () => {
  it.each(LOCAL_ROUTES)('runs the history scan on a $kind route without the global and system git config', (route) => {
    const invocations = runGitleaks(route);

    expect(
      invocations.map(({ args, env }) => ({ scan: args.find((arg) => arg === 'dir' || arg === 'git'), env })),
    ).toEqual([
      { scan: 'dir', env: {} },
      { scan: 'git', env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } },
    ]);
  });

  it('keeps the git config of the image on the image route', () => {
    const invocations = runGitleaks({ kind: 'image', reference: 'gitleaks@sha256:abc', release: '8.30.1', prefix: [] });

    expect(invocations.flatMap(({ args }) => args).filter((arg) => arg.startsWith('GIT_CONFIG'))).toEqual([]);
  });
});

describe('projectOsv', () => {
  it('records one finding per vulnerability group, with the lockfile, the package, and the severity', () => {
    const findings = projectOsv(readFixture('osv-scanner-2.7.1.json'), buildScanContext({}));

    expect(findings).toHaveLength(4);
    expect(findings[0]).toMatchObject({
      tool: 'osv-scanner',
      file: 'app/package-lock.json',
      detail: 'npm lodash@4.17.20',
      rule: expect.stringMatching(/^GHSA-/),
      severity: expect.stringMatching(/^\d/),
    });
  });
});

describe('projectSemgrep', () => {
  it('keeps the rule and location of each result and drops the matched lines and metavariables', () => {
    const findings = projectSemgrep(readSemgrepWithLines(), buildScanContext({}));

    expect(findings.map(({ rule, file, startLine, severity }) => ({ rule, file, startLine, severity }))).toEqual([
      { rule: 'fixture.hardcoded-api-key', file: 'app/config.js', startLine: 1, severity: 'ERROR' },
      { rule: 'fixture.eval-call', file: 'app/run.js', startLine: 1, severity: 'WARNING' },
    ]);
    const output = JSON.stringify(findings);
    for (const value of PLANTED_VALUES) expect(output).not.toContain(value);
    expect(output).not.toContain(FIXTURE_TREE);
  });

  it("removes the configured directory's dotted path from each rule ID", () => {
    const findings = projectSemgrep(
      prefixRuleIds(readSemgrepWithLines(), 'home.user.rules.python.lang.'),
      buildScanContext({}, { semgrepConfig: '/home/user/rules' }),
    );

    expect(findings.map(({ rule }) => rule)).toEqual([
      'python.lang.fixture.hardcoded-api-key',
      'python.lang.fixture.eval-call',
    ]);
  });

  it("removes a configured file's directory from each rule ID", () => {
    const findings = projectSemgrep(
      prefixRuleIds(readSemgrepWithLines(), 'home.user.'),
      buildScanContext({}, { semgrepConfig: '/home/user/owasp.yaml' }),
    );

    expect(findings.map(({ rule }) => rule)).toEqual(['fixture.hardcoded-api-key', 'fixture.eval-call']);
  });
});

describe('projectHadolint', () => {
  it('keeps the rule, the line, and the level, and drops the message', () => {
    const findings = projectHadolint(readFixture('hadolint-2.16.1.json'), buildScanContext({}));

    expect(findings.map(({ rule, startLine, severity }) => `${rule}:${startLine}:${severity}`)).toEqual([
      'DL3007:1:warning',
      'DL3008:2:warning',
      'DL3015:2:info',
      'DL3014:2:warning',
    ]);
    expect(JSON.stringify(findings)).not.toContain('apt-get');
  });
});

// region | Helpers

/** Builds one gitleaks history finding with planted personal data, overriding `fields`. */
function buildHistoryHit(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    RuleID: 'generic-api-key',
    File: 'app/config.js',
    StartLine: 3,
    EndLine: 4,
    Commit: 'c'.repeat(40),
    Fingerprint: 'app/config.js:generic-api-key:3',
    Author: 'Planted Author',
    Email: 'planted.author@example.org',
    Secret: 'REDACTED',
    ...fields,
  };
}

/**
 * Runs the gitleaks scanner through `route` with a tool that writes an empty report, and returns the scans'
 * invocations, the version read excluded.
 */
function runGitleaks(route: ToolRoute): Invocation[] {
  const invocations: Invocation[] = [];
  const context = buildScanContext(
    {
      git: () => '',
      runTool(invocation) {
        const reportIndex = invocation.args.indexOf('--report-path');
        if (reportIndex === -1) return { exitCode: 0, stdout: 'v8.30.1\n', stderr: '' };
        invocations.push(invocation);
        writeFileSync(invocation.args[reportIndex + 1] ?? '', '[]');
        return { exitCode: 0, stdout: '', stderr: '' };
      },
    },
    { scratch: makeScratchDir('gitleaks-run-') },
  );

  expect(gitleaksScanner.run(route, context)).toMatchObject({ status: 'ran' });
  return invocations;
}

/** Returns a semgrep report whose rule IDs start with `prefix`, as semgrep reports a rule loaded from a path. */
function prefixRuleIds(report: unknown, prefix: string): unknown {
  if (!isRecord(report) || !Array.isArray(report['results'])) throw new TypeError('expected a semgrep report');
  return {
    ...report,
    results: report['results'].map((result: unknown) =>
      isRecord(result) ? { ...result, check_id: `${prefix}${String(result['check_id'])}` } : result,
    ),
  };
}

// endregion | Helpers

import { describe, expect, it } from 'vitest';

import { isRecord } from '../../lib/type-guards.ts';
import { projectGitleaks } from '../scanners/gitleaks.ts';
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

  it('fills an empty commit with the oldest commit that git log lists for the lines', () => {
    const calls: string[][] = [];
    const context = buildScanContext({
      git: (args) => {
        calls.push([...args]);
        return `${'b'.repeat(40)}\n${'a'.repeat(40)}\n`;
      },
    });

    const [finding] = projectGitleaks([buildHistoryHit({ Commit: '' })], 'history', context);

    expect(calls).toEqual([['log', '--format=%H', '--no-patch', '-L3,4:app/config.js']]);
    expect(finding).toMatchObject({ commit: 'a'.repeat(40), detail: 'history' });
  });

  it('saves a null commit with the reason when git log fails', () => {
    const context = buildScanContext({
      git: () => {
        throw new Error('fatal: There is no path app/config.js in the commit');
      },
    });

    const [finding] = projectGitleaks([buildHistoryHit({ Commit: '' })], 'history', context);

    expect(finding).toMatchObject({
      commit: null,
      detail: 'history; commit not found: fatal: There is no path app/config.js in the commit',
    });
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

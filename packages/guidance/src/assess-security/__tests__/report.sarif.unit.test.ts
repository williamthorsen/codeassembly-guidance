import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { readChainStatus } from '../chain-status.ts';
import { runCli } from '../cli.ts';
import { realExportDependencies } from '../export-tree.ts';
import { readRunRecord } from '../run-record.ts';
import { buildContext } from '../test-utils/build-context.ts';
import { buildSealedRetest } from '../test-utils/build-match-retest.ts';
import { buildCoveringThemes, buildDocumentFacts, buildReportNotes } from '../test-utils/build-report-notes.ts';
import { BRIEF_FILE, resolveReportTemplate } from '../test-utils/library-content.ts';
import { DISPOSITIONS, queueRun, writeDispositions } from '../test-utils/report-fixtures.ts';
import { isValidSarif } from '../test-utils/validate-sarif.ts';

/** The `origin` remote that the stubbed git reports, with credentials that the log must not contain. */
const ORIGIN = 'https://reviewer:secret@github.com/example/shop.git';

describe('report with a SARIF log', () => {
  it("writes the log of a first review's final findings, valid SARIF 2.1.0, and names it in the run record", async () => {
    const runDir = textRun();

    const result = runReport(runDir, ORIGIN);

    expect(result).toMatchObject({ ok: true, sarif: { output: 'report.sarif', provenance: true } });
    const text = readFileSync(path.join(runDir, 'report.sarif'), 'utf8');
    await expect(isValidSarif(text)).resolves.toBe(true);
    expect(readRuleIds(text)).toStrictEqual(readFindingIds(result));
    expect(readRunRecord(runDir).report?.sarif).toBe('report.sarif');
  });

  it('names the reviewed repository by its origin remote without credentials, and the reviewed commit', () => {
    const runDir = textRun();

    const result = runReport(runDir, ORIGIN);

    const log = readFileSync(path.join(runDir, 'report.sarif'), 'utf8');
    expect(log).not.toContain('secret');
    expect(log).toContain('"repositoryUri": "https://github.com/example/shop.git"');
    expect(log).toContain(`"revisionId": "${result.ok ? String(result['commit']) : ''}"`);
  });

  it('rewrites an scp-style remote as https, and omits the provenance when the origin cannot be read', () => {
    const scpDir = textRun();
    runReport(scpDir, 'git@github.com:example/shop.git');
    expect(readFileSync(path.join(scpDir, 'report.sarif'), 'utf8')).toContain(
      '"repositoryUri": "https://github.com/example/shop.git"',
    );

    const unreadDir = textRun();
    const result = runReport(unreadDir, null);
    expect(result).toMatchObject({ ok: true, sarif: { provenance: false } });
    expect(readFileSync(path.join(unreadDir, 'report.sarif'), 'utf8')).not.toContain('versionControlProvenance');
  });

  it("writes the log of a retest's current findings, each with its status, valid SARIF 2.1.0", async () => {
    const runDir = buildSealedRetest();
    const current = readChainStatus(runDir)
      .findings.filter(({ status }) => status === 'open' || status === 'not-retested')
      .map(({ finding }) => finding);
    writeFileSync(
      path.join(runDir, 'report-notes.json'),
      JSON.stringify(buildReportNotes({ themes: buildCoveringThemes(current), document: buildDocumentFacts() })),
    );

    const result = runReport(runDir, ORIGIN);

    expect(result).toMatchObject({ ok: true });
    const text = readFileSync(path.join(runDir, 'report.sarif'), 'utf8');
    await expect(isValidSarif(text)).resolves.toBe(true);
    expect(readRuleIds(text)).toStrictEqual(readFindingIds(result));
    expect(readRuleIds(text).toSorted()).toStrictEqual(current.toSorted());
    expect(text).toContain('"status": "not-retested"');
  });
});

// region | Helpers

/** Returns the IDs of the findings that `report` printed, in its order. */
function readFindingIds(result: ReturnType<typeof runCli>): string[] {
  if (!result.ok) throw new Error(`report failed: ${result.message}`);
  const findings: unknown = result['findings'];
  if (!Array.isArray(findings)) throw new TypeError('report printed no findings');
  return findings.map((finding: unknown) =>
    typeof finding === 'object' && finding !== null && 'id' in finding ? String(finding.id) : '',
  );
}

/** Returns the rule ID of each result of a serialized log, in its order. */
function readRuleIds(text: string): string[] {
  return text
    .matchAll(/"ruleId": "(?<id>[^"]+)"/g)
    .map((match) => match.groups?.['id'] ?? '')
    .toArray();
}

/** Runs `report` with git stubbed to report `origin`, or to fail to read it when `origin` is null. */
function runReport(runDir: string, origin: string | null): ReturnType<typeof runCli> {
  const context = buildContext('/nowhere', {
    tree: {
      ...realExportDependencies,
      git(args, root) {
        if (args[0] !== 'remote') return realExportDependencies.git(args, root);
        if (origin === null) throw new Error('git remote failed: No such remote');
        return `${origin}\n`;
      },
    },
  });
  return runCli(
    ['report', '--run-dir', runDir, '--template', resolveReportTemplate('default'), '--brief', BRIEF_FILE],
    context,
  );
}

/** Builds a rehearsal under brief 27 whose final findings M01 and M03 have approved texts and themes. */
function textRun(): string {
  const runDir = queueRun({
    briefVersion: 27,
    notes: buildReportNotes({ themes: buildCoveringThemes(['M01', 'M03']) }),
  });
  writeDispositions(runDir, DISPOSITIONS);
  const texts = ['M01', 'M03'].map((row) => ({
    row,
    title: `${row} for the client`,
    description: `${row}: any user can read another user's account.`,
    attackPath: `${row}: request the account by its ID.`,
    fix: `${row}: check the owner of the account.`,
    weakness: { cwe: 'CWE-639', name: 'Authorization Bypass Through User-Controlled Key' },
  }));
  writeFileSync(path.join(runDir, 'finding-texts.json'), JSON.stringify({ reviewer: 'Ada', texts }));
  const ruled = runCli(['rule', '--run-dir', runDir], buildContext('/nowhere'));
  if (!ruled.ok) throw new Error(`rule failed: ${ruled.message}`);
  return runDir;
}

// endregion | Helpers

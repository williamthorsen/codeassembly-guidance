import type { Log, Result } from 'sarif';
import { describe, expect, it } from 'vitest';

import type { FindingAcceptance } from '../chain-status.ts';
import type { ReportResult } from '../report.ts';
import type { ReportFinding } from '../report-finding.ts';
import { buildSarif } from '../report-sarif.ts';
import { buildFollowUp, buildReportFinding } from '../test-utils/build-report-finding.ts';
import { isValidSarif } from '../test-utils/validate-sarif.ts';

const COMMIT = 'b'.repeat(40);

const REPOSITORY_URI = 'https://github.com/example/shop';

describe(buildSarif, () => {
  it('builds a log that validates against the SARIF 2.1.0 schema', async () => {
    const log = build([
      buildReportFinding(),
      buildReportFinding({ id: 'M02', text: null, endLine: null, locations: [location('app/a.ts', 3, null)] }),
    ]);

    await expect(isValidSarif(JSON.stringify(log))).resolves.toBe(true);
  });

  it('gives each finding one rule and one result, in the report order, the result citing its rule', () => {
    const log = build([buildReportFinding({ id: 'M03' }), buildReportFinding({ id: 'M01' })]);

    expect(readRules(log).map(({ id }) => id)).toStrictEqual(['M03', 'M01']);
    expect(readResults(log).map(({ ruleId, ruleIndex }) => [ruleId, ruleIndex])).toStrictEqual([
      ['M03', 0],
      ['M01', 1],
    ]);
  });

  it('maps each severity to a level and a security-severity in its band', () => {
    const severities = ['critical', 'high', 'medium', 'low'] as const;
    const log = build(severities.map((severity, index) => buildReportFinding({ id: `M0${index + 1}`, severity })));

    expect(readResults(log).map(({ level }) => level)).toStrictEqual(['error', 'error', 'warning', 'note']);
    expect(readRules(log).map(({ properties }): unknown => properties?.['security-severity'])).toStrictEqual([
      '9.5',
      '8.0',
      '5.5',
      '2.0',
    ]);
  });

  it('relates each rule to its CWE, tags it, and lists a CWE that two findings share once in the taxonomy', () => {
    const log = build([buildReportFinding(), buildReportFinding({ id: 'M02' })]);

    const [rule] = readRules(log);
    expect(rule?.relationships).toStrictEqual([
      { target: { id: '639', toolComponent: { name: 'CWE' } }, kinds: ['superset'] },
    ]);
    expect(rule?.properties?.tags).toStrictEqual(['security', 'external/cwe/cwe-639']);
    expect(log.runs[0]?.taxonomies).toStrictEqual([
      {
        name: 'CWE',
        organization: 'MITRE',
        informationUri: 'https://cwe.mitre.org/',
        taxa: [{ id: '639', name: 'Authorization Bypass Through User-Controlled Key' }],
      },
    ]);
  });

  it('states the approved text, and the report wording of a finding without one, never the lens wording beside it', () => {
    const texted = buildReportFinding();
    const untexted = buildReportFinding({ id: 'M02', text: null });
    const log = build([texted, untexted]);

    const [textedRule, untextedRule] = readRules(log);
    expect(textedRule).toMatchObject({
      shortDescription: { text: texted.text?.title },
      fullDescription: { text: texted.text?.description },
      help: { text: texted.text?.fix },
    });
    expect(untextedRule).toMatchObject({
      shortDescription: { text: 'A01 Broken Access Control' },
      fullDescription: { text: untexted.flaw },
      help: { text: 'Lens fix.' },
      properties: { tags: ['security'] },
    });
    expect(untextedRule?.relationships).toBeUndefined();
    const textedLog = JSON.stringify(build([texted]));
    for (const lensText of [texted.flaw, 'Lens attack path.', 'Lens fix.', 'lens-a/F01']) {
      expect(textedLog).not.toContain(lensText);
    }
  });

  it('omits the taxonomy when no finding names a CWE', () => {
    const log = build([buildReportFinding({ text: null })]);

    expect(log.runs[0]?.taxonomies).toBeUndefined();
  });

  it('gives every location, each path segment percent-encoded, and leaves out the end of an open range', () => {
    const log = build([
      buildReportFinding({
        locations: [location('app/[id]/my page.ts', 4, 9), location('lib/auth.ts', 20, null)],
      }),
    ]);

    expect(readResults(log)[0]?.locations).toStrictEqual([
      {
        physicalLocation: {
          artifactLocation: { uri: 'app/%5Bid%5D/my%20page.ts', uriBaseId: '%SRCROOT%' },
          region: { startLine: 4, endLine: 9 },
        },
      },
      {
        physicalLocation: {
          artifactLocation: { uri: 'lib/auth.ts', uriBaseId: '%SRCROOT%' },
          region: { startLine: 20 },
        },
      },
    ]);
  });

  it('states the client-facing properties, with each theme of the finding and its condition', () => {
    const finding = buildReportFinding({ likelihood: 3, impact: 1, condition: 'If the caller is signed in.' });
    const log = build([finding], {
      themes: [
        {
          id: 'T01',
          rootCause: 'Owner checks are missing',
          findings: ['M01'],
          fix: 'Check owners.',
          severity: 'medium',
        },
        { id: 'T02', rootCause: 'Other cause', findings: ['M09'], fix: 'Other fix.', severity: 'low' },
        { id: 'T03', rootCause: 'IDs are guessable', findings: ['M01'], fix: 'Use random IDs.', severity: 'medium' },
      ],
    });

    expect(readResults(log)[0]).toMatchObject({
      message: { text: finding.text?.description },
      fingerprints: { 'assess-security/finding': 'M01' },
      properties: {
        severity: 'medium',
        likelihood: 'high',
        impact: 'low',
        category: 'OWASP Top 10 A01: Broken Access Control',
        themes: [
          { id: 'T01', rootCause: 'Owner checks are missing' },
          { id: 'T03', rootCause: 'IDs are guessable' },
        ],
        attackPath: finding.text?.attackPath,
        fix: finding.text?.fix,
        condition: 'If the caller is signed in.',
      },
    });
  });

  it('leaves out the condition of an unconditional finding and the status of a first review', () => {
    const properties = readResults(build([buildReportFinding()]))[0]?.properties;

    expect(properties).not.toHaveProperty('condition');
    expect(properties).not.toHaveProperty('status');
  });

  it("states a retest finding's status, and suppresses one whose risk the client accepted at its severity", () => {
    const acceptance: Omit<FindingAcceptance, 'state'> = {
      severity: 'medium',
      decidedBy: 'The CTO',
      decidedOn: '2026-11-02',
      runId: 'run-1',
      record: 'A01',
      draft: false,
    };
    const log = build([
      buildReportFinding({ followUp: buildFollowUp({ status: 'not-retested' }) }),
      buildReportFinding({ id: 'M02', followUp: buildFollowUp({ acceptance: { ...acceptance, state: 'held' } }) }),
      buildReportFinding({ id: 'M03', followUp: buildFollowUp({ acceptance: { ...acceptance, state: 'stale' } }) }),
    ]);

    const [notRetested, held, stale] = readResults(log);
    expect(notRetested?.properties?.['status']).toBe('not-retested');
    expect(notRetested?.suppressions).toBeUndefined();
    expect(held?.suppressions).toStrictEqual([
      {
        kind: 'external',
        status: 'accepted',
        justification: 'Risk accepted at medium by The CTO on 2026-11-02.',
      },
    ]);
    expect(stale?.properties?.['status']).toBe('open');
    expect(stale?.suppressions).toBeUndefined();
  });

  it('names the reviewed commit and repository, and omits the provenance without a repository URI', () => {
    expect(build([]).runs[0]?.versionControlProvenance).toStrictEqual([
      { repositoryUri: REPOSITORY_URI, revisionId: COMMIT, mappedTo: { uriBaseId: '%SRCROOT%' } },
    ]);
    expect(buildSarif(source([]), { repositoryUri: null }).runs[0]?.versionControlProvenance).toBeUndefined();
  });

  it('names the tool and the brief version that the review followed', () => {
    expect(build([]).runs[0]?.tool.driver).toMatchObject({ name: 'assess-security', version: '27' });
  });
});

// region | Helpers

/** Builds the log of the findings, with the report's other parts as the overrides state them. */
function build(findings: ReportFinding[], overrides: Partial<Parameters<typeof buildSarif>[0]> = {}): Log {
  return buildSarif({ ...source(findings), ...overrides }, { repositoryUri: REPOSITORY_URI });
}

/** Builds a location of a finding, reported by one lens finding. */
function location(file: string, startLine: number, endLine: number | null): ReportFinding['locations'][number] {
  return { file, startLine, endLine, sources: ['lens-a/F01'] };
}

/** Returns the results of the log's run. */
function readResults(log: Log): Result[] {
  return log.runs[0]?.results ?? [];
}

/** Returns the rules of the log's tool. */
function readRules(log: Log): NonNullable<Log['runs'][number]['tool']['driver']['rules']> {
  return log.runs[0]?.tool.driver.rules ?? [];
}

/** Builds the parts of a report under brief 27 from which the log is built. */
function source(findings: ReportFinding[]): Pick<ReportResult, 'briefVersion' | 'commit' | 'findings' | 'themes'> {
  return { briefVersion: 27, commit: COMMIT, findings, themes: [] };
}

// endregion | Helpers

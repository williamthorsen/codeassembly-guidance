/** The report's final findings as a SARIF 2.1.0 log, for the client's tools to ingest. */
import type { Location, Log, ReportingDescriptor, ReportingDescriptorRelationship, Result } from 'sarif';

import type { Score, Severity } from './input-schemas.ts';
import type { ReportResult } from './report.ts';
import type { ReportFinding } from './report-finding.ts';
import { formatCategory, formatEntry, formatSourceField } from './report-format.ts';

/**
 * Builds the SARIF log of the report's final findings: one rule and one result per finding, in the report's order,
 * with only the text that the report gives the client. A finding's text falls back to what the report shows without
 * an approved one. A held acceptance suppresses its result; resolved findings are left out. Without a
 * `repositoryUri`, the log omits `versionControlProvenance`.
 */
export function buildSarif(report: SarifSource, context: { repositoryUri: string | null }): Log {
  const cwes = new Map<string, string>();
  for (const finding of report.findings) {
    const weakness = finding.text?.weakness;
    if (weakness !== undefined && !cwes.has(weakness.cwe)) cwes.set(weakness.cwe, weakness.name);
  }
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [
      {
        tool: {
          driver: {
            name: 'assess-security',
            version: String(report.briefVersion),
            rules: report.findings.map(buildRule),
          },
        },
        taxonomies:
          cwes.size === 0
            ? undefined
            : [
                {
                  name: CWE_TAXONOMY,
                  organization: 'MITRE',
                  informationUri: 'https://cwe.mitre.org/',
                  taxa: Array.from(cwes, ([cwe, name]) => ({ id: toCweNumber(cwe), name })),
                },
              ],
        originalUriBaseIds: { [SOURCE_ROOT]: { description: { text: 'The root of the reviewed repository.' } } },
        versionControlProvenance:
          context.repositoryUri === null
            ? undefined
            : [
                {
                  repositoryUri: context.repositoryUri,
                  revisionId: report.commit,
                  mappedTo: { uriBaseId: SOURCE_ROOT },
                },
              ],
        results: report.findings.map((finding, index) => buildResult(finding, index, report)),
      },
    ],
  };
}

// region | Helpers

/** The name of the CWE taxonomy that each rule's relationship targets. */
const CWE_TAXONOMY = 'CWE';

/** The SARIF level of each severity. */
const LEVEL_OF: Readonly<Record<Severity, Result.level>> = {
  critical: 'error',
  high: 'error',
  medium: 'warning',
  low: 'note',
};

/** Each severity's `security-severity`, inside the band that a code-scanning tool maps back to that severity. */
const SECURITY_SEVERITY_OF: Readonly<Record<Severity, string>> = {
  critical: '9.5',
  high: '8.0',
  medium: '5.5',
  low: '2.0',
};

/** The parts of the report from which the log is built. */
type SarifSource = Pick<ReportResult, 'briefVersion' | 'commit' | 'findings' | 'themes'>;

/** The URI base against which every location's path resolves: the root of the reviewed repository. */
const SOURCE_ROOT = '%SRCROOT%';

/** The word of each likelihood and impact score, as the brief's severity scale names it. */
const SCORE_WORD: Readonly<Record<Score, string>> = { 1: 'low', 2: 'medium', 3: 'high' };

/** Builds a finding's result, which cites its rule by `ruleIndex`, the finding's index in the report. */
function buildResult(finding: ReportFinding, index: number, report: SarifSource): Result {
  const acceptance = finding.followUp?.acceptance;
  return {
    ruleId: finding.id,
    ruleIndex: index,
    level: LEVEL_OF[finding.severity],
    message: { text: describeFinding(finding) },
    locations: finding.locations.map(buildLocation),
    fingerprints: { 'assess-security/finding': finding.id },
    suppressions:
      acceptance?.state === 'held'
        ? [
            {
              kind: 'external',
              status: 'accepted',
              justification: `Risk accepted at ${acceptance.severity} by ${acceptance.decidedBy} on ${acceptance.decidedOn}.`,
            },
          ]
        : undefined,
    properties: {
      severity: finding.severity,
      likelihood: SCORE_WORD[finding.likelihood],
      impact: SCORE_WORD[finding.impact],
      category: formatCategory(finding),
      themes: report.themes
        .filter(({ findings }) => findings.includes(finding.id))
        .map(({ id, rootCause }) => ({ id, rootCause })),
      attackPath: formatSourceField(finding, 'attackPath'),
      fix: formatSourceField(finding, 'fix'),
      ...(finding.condition !== null && { condition: finding.condition }),
      ...(finding.followUp !== null && { status: finding.followUp.status }),
    },
  };
}

/** Builds one location of a finding, its path relative to the repository root. */
function buildLocation(position: ReportFinding['locations'][number]): Location {
  return {
    physicalLocation: {
      artifactLocation: { uri: encodePath(position.file), uriBaseId: SOURCE_ROOT },
      region: {
        startLine: position.startLine,
        ...(position.endLine !== null && { endLine: position.endLine }),
      },
    },
  };
}

/** Builds a finding's rule, which relates it to its CWE when its approved text names one. */
function buildRule(finding: ReportFinding): ReportingDescriptor {
  const weakness = finding.text?.weakness;
  const relationships: ReportingDescriptorRelationship[] | undefined =
    weakness === undefined
      ? undefined
      : [{ target: { id: toCweNumber(weakness.cwe), toolComponent: { name: CWE_TAXONOMY } }, kinds: ['superset'] }];
  return {
    id: finding.id,
    shortDescription: { text: finding.text?.title ?? formatEntry(finding) },
    fullDescription: { text: describeFinding(finding) },
    help: { text: formatSourceField(finding, 'fix') },
    relationships,
    properties: {
      tags: ['security', ...(weakness === undefined ? [] : [`external/cwe/cwe-${toCweNumber(weakness.cwe)}`])],
      'security-severity': SECURITY_SEVERITY_OF[finding.severity],
    },
  };
}

/** Returns the finding's description as the report states it. */
function describeFinding(finding: ReportFinding): string {
  return finding.text?.description ?? finding.flaw;
}

/** Returns a repository-relative path as a URI reference, each segment percent-encoded. */
function encodePath(file: string): string {
  return file
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/** Returns the number of a `CWE-{n}` identifier. */
function toCweNumber(cwe: string): string {
  return cwe.slice('CWE-'.length);
}

// endregion | Helpers

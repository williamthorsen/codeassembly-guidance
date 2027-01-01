import { describe, expect, it } from 'vitest';

import { isRecord } from '../../lib/type-guards.ts';
import preferencesSchema from '../../schemas/preferences.v1.json' with { type: 'json' };
import { findNearestKey } from '../find-nearest-key.ts';
import { ANNOTATION_KEYWORDS, type Finding, HANDLED_KEYWORDS, validatePreferences } from '../validate-preferences.ts';

describe(validatePreferences, () => {
  it('accepts a document that omits every optional key', () => {
    expect(validatePreferences({}, preferencesSchema)).toEqual([]);
  });

  it('accepts a declared project stage', () => {
    const document = { project: { maturity: 'hobby', sensitivity: 'low', audience: 'owner' } };
    expect(validatePreferences(document, preferencesSchema)).toEqual([]);
  });

  it('accepts an assessment-run store and rejects a non-string one', () => {
    expect(validatePreferences({ assessment_records: { store: 'assessment-records' } }, preferencesSchema)).toEqual([]);
    expect(
      validatePreferences({ assessment_records: { store: 3 } }, preferencesSchema).map((finding) => finding.path),
    ).toEqual(['assessment_records.store']);
  });

  it('accepts a triage_feedback deferral interval and rejects one below 1', () => {
    expect(validatePreferences({ triage_feedback: { defer_days: 14 } }, preferencesSchema)).toEqual([]);
    expect(
      validatePreferences({ triage_feedback: { defer_days: 0 } }, preferencesSchema).map((finding) => finding.path),
    ).toEqual(['triage_feedback.defer_days']);
  });

  it('accepts an email feed and reports a feed with an unsupported channel or a missing field', () => {
    const feed = { name: 'client', channel: 'email', query: 'from:(@example.com)', kb: 'client' };
    expect(validatePreferences({ correspondence: { feeds: [feed] } }, preferencesSchema)).toEqual([]);
    const { kb: _omitted, ...feedWithoutKb } = feed;
    expect(
      validatePreferences(
        { correspondence: { feeds: [{ ...feed, channel: 'slack' }, feedWithoutKb] } },
        preferencesSchema,
      ).map(formatFinding),
    ).toEqual([
      'error correspondence.feeds[0].channel: must be one of "email" (got "slack")',
      "error correspondence.feeds[1]: missing required key 'kb'",
    ]);
  });

  it('accepts a Linear integration that names its team and a Jira `done_status`', () => {
    const document = {
      integrations: { jira: { enabled: false, done_status: 'Closed' }, linear: { enabled: true, team: 'ABC' } },
    };
    expect(validatePreferences(document, preferencesSchema)).toEqual([]);
  });

  it('reports an enabled Linear integration without a team as an error', () => {
    expect(
      validatePreferences({ integrations: { linear: { enabled: true } } }, preferencesSchema).map(formatFinding),
    ).toEqual(["error integrations.linear: missing required key 'team'"]);
  });

  it('reports a known key with an invalid value as an error', () => {
    expect(validatePreferences({ project: { maturity: 'prod' } }, preferencesSchema).map(formatFinding)).toEqual([
      'error project.maturity: must be one of "exploration", "hobby", "early", "production" (got "prod")',
    ]);
  });

  it('reports a missing required key as an error', () => {
    expect(validatePreferences({ commit: {} }, preferencesSchema).map(formatFinding)).toEqual([
      "error commit: missing required key 'title_format'",
    ]);
  });

  it('reports an unrecognized key as a warning naming the nearest known key', () => {
    const findings = validatePreferences({ projct: {}, project: { maturty: 'hobby' } }, preferencesSchema);
    expect(findings.map(formatFinding)).toEqual([
      "warning projct: unrecognized key; did you mean 'project'?",
      "warning project.maturty: unrecognized key; did you mean 'maturity'?",
    ]);
  });

  it('reports an unrecognized key without a suggestion when every known key is too far from it', () => {
    expect(validatePreferences({ deployment: 'x' }, preferencesSchema).map(formatFinding)).toEqual([
      'warning deployment: unrecognized key',
    ]);
  });

  it('checks values under a schema-valued `additionalProperties` and inside arrays', () => {
    const document = { artifacts: { paths: { chats: 3 } }, editors: [{ name: 'Webstorm', command: 'webstorm' }] };
    expect(validatePreferences(document, preferencesSchema).map(formatFinding)).toEqual([
      'error artifacts.paths.chats: expected string (got 3)',
      "error editors[0]: missing required key 'extensions'",
    ]);
  });

  it('reports a top-level scalar as an error', () => {
    expect(validatePreferences('hobby', preferencesSchema).map(formatFinding)).toEqual([
      'error (root): expected object (got "hobby")',
    ]);
  });

  it('enforces `minimum` and `minLength`', () => {
    const document = { ticket: { title_format: '{title}', pull: { now: '', staleBranchDays: 0 } } };
    expect(validatePreferences(document, preferencesSchema).map(formatFinding)).toEqual([
      'error ticket.pull.now: must be at least 1 characters long',
      'error ticket.pull.staleBranchDays: must be at least 1 (got 0)',
    ]);
  });

  it('enforces `exclusiveMinimum`', () => {
    const document = { assessment_records: { thresholds: { 'code-health': { age: 0, churn: 0.25 } } } };
    expect(validatePreferences(document, preferencesSchema).map(formatFinding)).toEqual([
      'error assessment_records.thresholds.code-health.age: must be greater than 0 (got 0)',
    ]);
  });

  it('reports an invalid `project.stages` entry by its indexed key path', () => {
    const document = { project: { stages: [{ path: 'apps/a', maturity: 'early' }, { path: 'apps/b' }] } };
    expect(validatePreferences(document, preferencesSchema).map(formatFinding)).toEqual([
      'error project.stages[1]: must have at least 2 keys (got 1)',
    ]);
  });

  it('handles or annotates every keyword that the preferences schema uses', () => {
    const known = new Set([...HANDLED_KEYWORDS, ...ANNOTATION_KEYWORDS]);
    const unhandled = [...collectKeywords(preferencesSchema).difference(known)];
    expect(unhandled).toEqual([]);
  });
});

describe(findNearestKey, () => {
  it('returns the known key within the edit-distance threshold, ignoring case', () => {
    expect(findNearestKey('Maturty', ['maturity', 'slug'])).toBe('maturity');
  });

  it('breaks a tie in favor of the alphabetically first key', () => {
    expect(findNearestKey('pr', ['ps', 'pa'])).toBe('pa');
  });

  it('returns undefined when every known key is beyond the threshold', () => {
    expect(findNearestKey('deployment', ['project', 'repository'])).toBeUndefined();
  });
});

// region | Helpers

/** Renders a finding as one line, so that an assertion reads as the finding does. */
function formatFinding(finding: Finding): string {
  return `${finding.level} ${finding.path}: ${finding.message}`;
}

/**
 * Collects the keywords used by a schema node and its subschemas. Keys under `properties` are property names, so the
 * walk descends into their values rather than collecting them.
 */
function collectKeywords(schema: unknown): Set<string> {
  const keywords = new Set<string>();
  if (!isRecord(schema)) {
    return keywords;
  }
  for (const [keyword, value] of Object.entries(schema)) {
    keywords.add(keyword);
    for (const subschema of listSubschemas(keyword, value)) {
      for (const nested of collectKeywords(subschema)) {
        keywords.add(nested);
      }
    }
  }
  return keywords;
}

/**
 * Returns the subschemas contained in one keyword's value: every property schema, or the one `items` or
 * `additionalProperties` schema.
 */
function listSubschemas(keyword: string, value: unknown): unknown[] {
  if (keyword === 'properties') {
    return isRecord(value) ? Object.values(value) : [];
  }
  return keyword === 'items' || keyword === 'additionalProperties' ? [value] : [];
}

// endregion | Helpers

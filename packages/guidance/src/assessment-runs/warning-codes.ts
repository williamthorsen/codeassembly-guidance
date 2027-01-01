/**
 * The closed set of codes that `rank` gives its warnings, each with its effect on the entries that the warning concerns
 * and a one-line meaning, and the subset that a probe may report.
 */

/** Whether a warning leaves an entry that it concerns unsafe to act on, because the entry may be pending or gated. */
export type WarningEffect = 'informational' | 'unsafe';

/** Every warning code, in the order in which `rank --help` lists them. */
export const WARNING_CODES = [
  { code: 'store-not-refreshed', effect: 'unsafe', meaning: 'the store was read without a refresh' },
  { code: 'pending-check-not-run', effect: 'unsafe', meaning: 'the open run tickets could not be listed' },
  {
    code: 'open-issue-listing-truncated',
    effect: 'unsafe',
    meaning: 'the open-issue listing reached its limit; a pending run may be missed',
  },
  {
    code: 'gated-check-not-run',
    effect: 'unsafe',
    meaning: 'the state of the ticket that the last record cites could not be read',
  },
  { code: 'invalid-policy', effect: 'informational', meaning: 'a policy file does not parse or validate; skipped' },
  {
    code: 'unknown-threshold-signal',
    effect: 'informational',
    meaning: 'a threshold override names a signal that the policy does not declare',
  },
  { code: 'invalid-threshold', effect: 'informational', meaning: 'a threshold override is not a positive number' },
  {
    code: 'no-github-origin',
    effect: 'informational',
    meaning: 'the clone does not have a GitHub origin remote; skipped',
  },
  { code: 'probe-failed', effect: 'informational', meaning: "the kind's probe command failed; skipped" },
  {
    code: 'probe-output-not-json',
    effect: 'informational',
    meaning: "the kind's probe printed output that is not JSON; skipped",
  },
  {
    code: 'probe-output-invalid',
    effect: 'informational',
    meaning: "the kind's probe printed a non-conforming output; skipped",
  },
  { code: 'probe-warning', effect: 'informational', meaning: 'a probe reported a warning without a code' },
  {
    code: 'record-unparseable',
    effect: 'informational',
    meaning: 'a record does not parse; an older one is read',
  },
  {
    code: 'record-without-commit',
    effect: 'informational',
    meaning: 'the record has no commit; measured from the last commit before its time',
  },
  {
    code: 'assessed-commit-unreachable',
    effect: 'informational',
    meaning: "the assessed commit is unreachable; measured from the record's time",
  },
  {
    code: 'no-base-commit',
    effect: 'informational',
    meaning: "no commit precedes the record's time; churn and age are unknown",
  },
  { code: 'scope-not-at-head', effect: 'informational', meaning: 'the scope does not exist at HEAD' },
  {
    code: 'scope-moved-without-majority',
    effect: 'informational',
    meaning: 'the scope is missing at HEAD, and no directory holds most of its files',
  },
  {
    code: 'scope-moved',
    effect: 'informational',
    meaning: 'the scope is measured from its record at an earlier path',
  },
  { code: 'set-apart-pending', effect: 'informational', meaning: 'an open ticket schedules a run of the scope' },
  { code: 'set-apart-gated', effect: 'informational', meaning: "the last run's triage is open" },
  { code: 'set-apart-missing', effect: 'informational', meaning: 'the scope does not exist at HEAD; not ranked' },
] as const satisfies ReadonlyArray<{ code: string; effect: WarningEffect; meaning: string }>;

export type RankWarningCode = (typeof WARNING_CODES)[number]['code'];

/** The codes that a probe may give its warnings; `rank` gives a probe warning without one `probe-warning`. */
export const PROBE_WARNING_CODES = [
  'record-unparseable',
  'record-without-commit',
  'assessed-commit-unreachable',
  'no-base-commit',
  'scope-not-at-head',
  'scope-moved-without-majority',
  'scope-moved',
] as const satisfies readonly RankWarningCode[];

export type ProbeWarningCode = (typeof PROBE_WARNING_CODES)[number];

/** A warning with its code, before `rank` adds the repository, kind, and scope that it concerns. */
export interface CodedWarning {
  code: RankWarningCode;
  message: string;
}

/** A warning that reading a scope's records raised. */
export interface RecordReadWarning {
  code: ProbeWarningCode;
  message: string;
}

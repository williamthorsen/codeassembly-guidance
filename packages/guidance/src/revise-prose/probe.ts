/**
 * The `probe` command: reports to the assessment ledger's `rank` how far a clone's prose sweep is behind the rules
 * that the deployed skill document declares, from the clone's own sweep record, in the ledger's probe shape.
 */
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import {
  parseProbeRequest,
  PROBE_VERSION,
  type ProbeOutput,
  type ProbeScope,
  type ProbeWarning,
  type SignalMeasurement,
} from '../assessment-runs/probe-schema.ts';
import { scanFlags } from '../lib/parse-flags.ts';
import { parseRecord, RECORD_PATH } from './parse-record.ts';
import { readSweepVersions } from './read-sweep-versions.ts';
import { isUnderRoot } from './record.ts';
import { buildArgVersions, selectRuleVersions } from './sweep-versions.ts';
import type { ProseRecord } from './types.ts';

/** The signal that counts the versioned rules for which the record lacks the current sweep version. */
export const RULE_VERSIONS = 'rule-versions';

/** Returns a file's content, or undefined when it does not exist. */
export type ReadFile = (file: string) => string | undefined;

/** What the `probe` command produces: its output, its help, or a failure with the exit code that it takes. */
export type ProbeCommandResult =
  | { kind: 'output'; output: ProbeOutput }
  | { kind: 'help'; text: string }
  | { kind: 'failure'; exitCode: 1 | 2; message: string };

/**
 * Runs the probe over the request that `readStdin` returns, read only once the flags ask for a run. A clone without a
 * sweep record reports no scopes; one with a record reports the repository as `.`. An invalid invocation or request
 * exits 2, and a skill document that cannot be read exits 1, so that `rank` reports either as a failed probe.
 */
export async function runProbe(input: {
  argv: readonly string[];
  readStdin: () => Promise<string>;
  readFile: ReadFile;
}): Promise<ProbeCommandResult> {
  let skillDoc: string;
  try {
    const scanned = scanFlags(input.argv, [
      { name: 'help', takesValue: false },
      { name: 'skill-doc', takesValue: true },
    ]);
    if (scanned.flags.some((flag) => flag.name === 'help') || scanned.positionals.includes('-h'))
      return { kind: 'help', text: buildProbeHelp() };
    if (scanned.positionals.length > 0) throw new Error(`unexpected argument "${scanned.positionals.join(' ')}"`);
    const named = scanned.flags.find((flag) => flag.name === 'skill-doc')?.value;
    if (named === undefined || named === null || named === '') throw new Error('--skill-doc <path> is required');
    skillDoc = named;
  } catch (error) {
    return { kind: 'failure', exitCode: 2, message: describeError(error) };
  }

  let value: unknown;
  try {
    value = JSON.parse(await input.readStdin());
  } catch (error) {
    return { kind: 'failure', exitCode: 2, message: `the request on stdin is not JSON: ${describeError(error)}` };
  }
  const parsed = parseProbeRequest(value);
  if (!parsed.ok) return { kind: 'failure', exitCode: 2, message: `the request is invalid: ${parsed.message}` };
  const { request } = parsed;

  const document = input.readFile(skillDoc);
  if (document === undefined) return { kind: 'failure', exitCode: 1, message: `cannot read ${skillDoc}` };

  const output: ProbeOutput = {
    probeVersion: PROBE_VERSION,
    kind: request.kind,
    repository: request.repository,
    scopes: [],
    warnings: [],
  };
  const content = input.readFile(path.join(request.repositoryPath, RECORD_PATH));
  if (content === undefined) return { kind: 'output', output };

  const versions = buildArgVersions(readSweepVersions(document));
  let record: ProseRecord;
  try {
    record = parseRecord(content, versions);
  } catch (error) {
    const warning: ProbeWarning = { code: 'record-unparseable', scope: '.', message: describeError(error) };
    return { kind: 'output', output: { ...output, warnings: [warning] } };
  }

  const current = selectRuleVersions(versions);
  const signals: Record<string, SignalMeasurement> = {};
  for (const name of Object.keys(request.signals)) {
    signals[name] =
      name === RULE_VERSIONS
        ? measureRuleVersions(record, current)
        : { value: null, detail: `the revise-prose probe does not measure ${name}` };
  }
  const scope: ProbeScope = { scope: '.', exists: true, lastRun: findLastRun(record), signals };
  return { kind: 'output', output: { ...output, scopes: [scope] } };
}

// region | Helpers

/** Returns the usage text that `probe --help` prints. */
function buildProbeHelp(): string {
  return [
    'revise-prose probe: report how far a clone is behind the deployed prose rules, for the assessment ledger',
    '',
    'Usage:',
    '  revise-prose probe --skill-doc <path> < request.json',
    '',
    'Stdin: the probe request that the assessment-runs rank command writes.',
    `Stdout: one probe output (version ${String(PROBE_VERSION)}). A clone without ${RECORD_PATH} reports no scopes; one`,
    `with it reports the scope ".", whose ${RULE_VERSIONS} signal counts the versioned rules that the skill document`,
    'declares and that the record lacks at that sweep version, or holds under narrower roots than its widest ones.',
    '',
    'Options:',
    '  --skill-doc <path>   The deployed revise-prose SKILL.md, whose markers declare the rules and their versions',
    '  -h, --help           Print this help',
    '',
    'Exit codes: 0 on an output, 1 when the skill document cannot be read, 2 on an invalid invocation or request.',
    '',
  ].join('\n');
}

/** Returns the newest sweep date across the record's rules, or null when it records none. */
function findLastRun(record: ProseRecord): ProbeScope['lastRun'] {
  const newest = Object.values(record.rules)
    .map((coverage) => coverage['swept-at'])
    .toSorted()
    .at(-1);
  return newest === undefined ? null : { time: newest };
}

/**
 * Counts the current versioned rules that the record does not hold as swept, naming them in the detail. A rule is
 * behind when the record lacks its current sweep version, or when its roots do not cover every root that any rule of
 * the record covers: A sweep of a raised version narrowed to one directory replaces the rule's roots with that
 * directory's, and the rest of the repository has not been swept at the new version.
 */
function measureRuleVersions(record: ProseRecord, current: ReadonlyMap<string, string>): SignalMeasurement {
  const widest = new Set(Object.values(record.rules).flatMap((coverage) => coverage.roots));
  const behind = current
    .entries()
    .filter(([rule, version]) => {
      const coverage = record.rules[rule];
      if (coverage?.version !== version) return true;
      return !widest.values().every((root) => coverage.roots.some((covered) => isUnderRoot(root, covered)));
    })
    .map(([rule]) => rule)
    .toArray()
    .toSorted();
  return behind.length === 0 ? { value: 0 } : { value: behind.length, detail: behind.join(', ') };
}

// endregion | Helpers

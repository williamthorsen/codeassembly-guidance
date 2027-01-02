/**
 * The `probe` command: reports to the assessment ledger's `rank` how much each file that a streamline review read has
 * grown since that review, from the clone's own review record, in the ledger's probe shape.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import {
  parseProbeRequest,
  PROBE_VERSION,
  type ProbeOutput,
  type ProbeScope,
  type SignalMeasurement,
} from '../assessment-runs/probe-schema.ts';
import { scanFlags } from '../lib/parse-flags.ts';
import type { StreamlineGit } from './git.ts';
import { measureDeployedBytes } from './measure.ts';
import { parseRecord, RECORD_PATH } from './record.ts';
import { findRepositoryRoot, NotARepositoryError } from './resolve.ts';
import type { GuidanceRecord, ReviewEntry } from './types.ts';

/** The signal that states how far a reviewed file's deployed bytes have grown past its review's baseline. */
export const GROWTH = 'growth';

/** What the `probe` command produces: its output, its help, or a failure with the exit code that it takes. */
export type ProbeCommandResult =
  | { kind: 'output'; output: ProbeOutput }
  | { kind: 'help'; text: string }
  | { kind: 'failure'; exitCode: 1 | 2; message: string };

/**
 * Runs the probe over the request that `readStdin` returns, read only once the flags ask for a run. A clone without a
 * review record reports no scopes; one with a record reports each reviewed file as a scope. An invalid invocation or
 * request exits 2, and a repository path outside a git working tree exits 1, so that `rank` reports either as a failed
 * probe.
 */
export async function runProbe(input: {
  argv: readonly string[];
  readStdin: () => Promise<string>;
  git: StreamlineGit;
}): Promise<ProbeCommandResult> {
  try {
    const scanned = scanFlags(input.argv, [{ name: 'help', takesValue: false }]);
    if (scanned.flags.length > 0 || scanned.positionals.includes('-h')) return { kind: 'help', text: buildProbeHelp() };
    if (scanned.positionals.length > 0) throw new Error(`unexpected argument "${scanned.positionals.join(' ')}"`);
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

  let root: string;
  try {
    root = findRepositoryRoot(request.repositoryPath, input.git);
  } catch (error) {
    if (!(error instanceof NotARepositoryError)) throw error;
    return { kind: 'failure', exitCode: 1, message: error.message };
  }

  const output: ProbeOutput = {
    probeVersion: PROBE_VERSION,
    kind: request.kind,
    repository: request.repository,
    scopes: [],
    warnings: [],
  };
  const content = readOptionalFile(path.join(root, RECORD_PATH));
  if (content === undefined) return { kind: 'output', output };

  let record: GuidanceRecord;
  try {
    record = parseRecord(content);
  } catch (error) {
    return {
      kind: 'output',
      output: { ...output, warnings: [{ code: 'record-unparseable', message: describeError(error) }] },
    };
  }

  const existing = record.reviewed.map((entry) => entry.file).filter((file) => existsSync(path.join(root, file)));
  const deployedBytes = await measureDeployedBytes(root, existing, input.git);
  const present = new Set(existing);
  const scopes = record.reviewed
    .toSorted((left, right) => left.file.localeCompare(right.file))
    .map((entry): ProbeScope => {
      const exists = present.has(entry.file);
      const signals: Record<string, SignalMeasurement> = {};
      for (const name of Object.keys(request.signals)) {
        signals[name] =
          name === GROWTH
            ? measureGrowth(entry, exists, deployedBytes.get(entry.file))
            : { value: null, detail: `the streamline-guidance probe does not measure ${name}` };
      }
      return { scope: entry.file, exists, lastRun: { time: entry['reviewed-at'] }, signals };
    });
  return { kind: 'output', output: { ...output, scopes } };
}

// region | Helpers

/** Returns the usage text that `probe --help` prints. */
function buildProbeHelp(): string {
  return [
    'streamline-guidance probe: report how much each reviewed guidance file has grown, for the assessment ledger',
    '',
    'Usage:',
    '  streamline-guidance probe < request.json',
    '',
    'Stdin: the probe request that the assessment-runs rank command writes.',
    `Stdout: one probe output (version ${String(PROBE_VERSION)}). A clone without ${RECORD_PATH} reports no scopes; one`,
    "with it reports each reviewed file as a scope, last run on its review date. Its growth signal is the file's",
    'deployed bytes now over the bytes that its newest review left it at, minus 1, floored at 0. Growth is unknown when',
    'the review lacks a byte count, when that count is 0, or when the file cannot be measured now. A reviewed file that',
    'no longer exists is reported with exists: false.',
    '',
    'Options:',
    '  -h, --help   Print this help',
    '',
    'Exit codes: 0 on an output, 1 when the repository path is not in a git working tree, 2 on an invalid invocation or',
    'request.',
    '',
  ].join('\n');
}

/** Measures a reviewed file's growth past its review's baseline, or unknown with the reason. */
function measureGrowth(entry: ReviewEntry, exists: boolean, now: number | undefined): SignalMeasurement {
  if (!exists) return { value: null, detail: 'the file no longer exists' };
  const baseline = entry['deployed-bytes'];
  if (baseline === undefined) return { value: null, detail: 'the review did not record a byte count' };
  if (baseline === 0) return { value: null, detail: 'the review recorded 0 bytes' };
  if (now === undefined) return { value: null, detail: 'the file cannot be measured now' };
  return { value: Math.max(0, now / baseline - 1), detail: `${String(baseline)} → ${String(now)} bytes` };
}

/** Reads a file, or returns undefined when it cannot be read. */
function readOptionalFile(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

// endregion | Helpers

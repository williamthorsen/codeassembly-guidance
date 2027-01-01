/**
 * The per-kind assessment policy: its schema, its discovery in a harness's skills, and the thresholds that result once
 * the machine's overrides apply.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { z } from 'zod';

import { isRecord } from '../lib/type-guards.ts';
import type { ProbeSignalConfig } from './probe-schema.ts';
import type { CodedWarning } from './warning-codes.ts';

/** The file name of a kind's policy, in its skill's directory. */
export const POLICY_FILE = 'assessment-policy.json';

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The signal that fires on any change to a path that its `include` globs match. */
export const WATCHED_FILES = 'watched-files';

/** One kind's policy, as its skill ships it. */
export const AssessmentPolicySchema = z
  .strictObject({
    kind: z.string().regex(KEBAB_CASE, 'must be kebab-case'),
    skill: z.string().regex(KEBAB_CASE, 'must be kebab-case'),
    inventory: z.enum(['workspace-packages', 'repository', 'recorded']),
    probe: z.strictObject({ command: z.array(z.string().min(1)).min(1) }).optional(),
    signals: z.record(
      z.string().regex(KEBAB_CASE, 'must be kebab-case'),
      z.strictObject({
        threshold: z.number().positive(),
        include: z.array(z.string().min(1)).min(1).optional(),
        exclude: z.array(z.string().min(1)).optional(),
      }),
    ),
  })
  .refine(
    (policy) => policy.signals[WATCHED_FILES] === undefined || policy.signals[WATCHED_FILES].include !== undefined,
    {
      error: `${WATCHED_FILES} must declare the paths that it watches`,
      path: ['signals', WATCHED_FILES, 'include'],
    },
  );

export type AssessmentPolicy = z.infer<typeof AssessmentPolicySchema>;

/** A policy found in a harness, with the directory that contains its file. */
export interface DiscoveredPolicy {
  policy: AssessmentPolicy;
  file: string;
  skillDir: string;
}

/**
 * Finds every `skills/*\/assessment-policy.json` under `harnessDir`, narrowed to `kind` when given. A file that does
 * not parse or validate becomes a warning naming its path.
 */
export function discoverPolicies(
  harnessDir: string,
  kind?: string,
): { policies: DiscoveredPolicy[]; warnings: CodedWarning[] } {
  const skillsDir = path.join(harnessDir, 'skills');
  const policies: DiscoveredPolicy[] = [];
  const warnings: CodedWarning[] = [];
  let entries: string[];
  try {
    entries = readdirSync(skillsDir).toSorted();
  } catch {
    return { policies, warnings };
  }
  for (const entry of entries) {
    const file = path.join(skillsDir, entry, POLICY_FILE);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const parsed = parsePolicy(text);
    if (!parsed.ok) {
      warnings.push({ code: 'invalid-policy', message: `${file}: ${parsed.message}` });
      continue;
    }
    if (kind !== undefined && parsed.policy.kind !== kind) continue;
    policies.push({ policy: parsed.policy, file, skillDir: path.dirname(file) });
  }
  return { policies, warnings };
}

/** Expands `{skill_dir}` in each element of a policy's probe command. */
export function expandProbeCommand(command: readonly string[], skillDir: string): string[] {
  return command.map((part) => part.split('{skill_dir}').join(skillDir));
}

/** Parses and validates a policy file's text, returning every issue as one message when it does not conform. */
export function parsePolicy(text: string): { ok: true; policy: AssessmentPolicy } | { ok: false; message: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, message: describeError(error) };
  }
  const parsed = AssessmentPolicySchema.safeParse(value);
  if (parsed.success) return { ok: true, policy: parsed.data };
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(policy)'}: ${issue.message}`);
  return { ok: false, message: issues.join('; ') };
}

/**
 * Returns each signal's threshold, inclusions, and exclusions, with `assessment_records.thresholds.{kind}.{signal}`
 * from the global preferences replacing the policy's threshold. An override that is not a positive number, or that
 * names a signal which the policy does not declare, becomes a warning.
 */
export function resolveSignals(
  policy: AssessmentPolicy,
  globalPreferences: Record<string, unknown>,
): { signals: Record<string, ProbeSignalConfig>; warnings: CodedWarning[] } {
  const section = globalPreferences['assessment_records'];
  const thresholds = isRecord(section) ? section['thresholds'] : undefined;
  const overrides = isRecord(thresholds) ? thresholds[policy.kind] : undefined;
  const warnings: CodedWarning[] = [];
  const signals: Record<string, ProbeSignalConfig> = {};
  for (const [name, signal] of Object.entries(policy.signals)) {
    signals[name] = {
      threshold: signal.threshold,
      ...(signal.include !== undefined && { include: signal.include }),
      exclude: signal.exclude ?? [],
    };
  }
  if (!isRecord(overrides)) return { signals, warnings };
  for (const [name, value] of Object.entries(overrides)) {
    const key = `assessment_records.thresholds.${policy.kind}.${name}`;
    const signal = signals[name];
    if (signal === undefined) {
      warnings.push({
        code: 'unknown-threshold-signal',
        message: `${key} names a signal that the ${policy.kind} policy does not declare`,
      });
    } else if (typeof value === 'number' && value > 0) {
      signal.threshold = value;
    } else {
      warnings.push({ code: 'invalid-threshold', message: `${key} must be a positive number` });
    }
  }
  return { signals, warnings };
}

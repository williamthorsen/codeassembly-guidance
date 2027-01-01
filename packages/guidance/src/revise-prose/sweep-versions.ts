/**
 * The sweep versions that the named rules and units declare, shared by the sweep and the probe so that both compute
 * coverage against the same versions.
 */
import type { ParsedArgs, SweepVersions, VersionedRule } from './types.ts';

/** Builds the versions that the named rules and units declare, keeping only the rules that declare a sweep version. */
export function buildArgVersions(args: Pick<ParsedArgs, 'rules' | 'units'>): SweepVersions {
  const rules = new Map<string, VersionedRule>();
  for (const { rule, unit, version } of args.rules) {
    if (version !== undefined) rules.set(rule, { unit, version });
  }
  return { units: args.units, rules };
}

/** Returns each versioned rule's sweep version, by rule. */
export function selectRuleVersions(versions: SweepVersions): ReadonlyMap<string, string> {
  return new Map(versions.rules.entries().map(([rule, { version }]) => [rule, version]));
}

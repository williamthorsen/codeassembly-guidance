/**
 * Claude Code deny rules for a client's clone: a fixed baseline, plus one rule per invocation of a risky entry point.
 */
import { isRecord } from '../lib/type-guards.ts';
import type { EntryPoint } from './inventory.ts';
import { PRODUCTION_CLIS } from './production-clis.ts';

/** The classes into which the agent sorts each entry point; every class but `none` is denied. */
export const ENTRY_POINT_CLASSES = ['deploy', 'none', 'publish', 'shared-write', 'spend'] as const;

export type EntryPointClass = (typeof ENTRY_POINT_CLASSES)[number];

/** The outcome of reading the agent's classification against the inventory. */
export type ClassificationOutcome =
  | { ok: true; classes: Map<string, EntryPointClass> }
  | { ok: false; error: 'invalid-classification'; message: string; details?: Record<string, unknown> };

/**
 * Commands that send to the client or change a shared system, denied in every clone. `gh api` is denied whole because
 * a prefix rule cannot tell its writes from its reads.
 */
export const BASELINE_DENY_PREFIXES: readonly string[] = [
  'gh api',
  'gh issue close',
  'gh issue comment',
  'gh issue create',
  'gh issue delete',
  'gh issue edit',
  'gh pr close',
  'gh pr comment',
  'gh pr create',
  'gh pr edit',
  'gh pr merge',
  'gh pr review',
  'gh release',
  'gh repo',
  'gh secret',
  'gh variable',
  'bun publish',
  'docker push',
  'gh workflow run',
  'git * push',
  'git push',
  'npm publish',
  'pnpm publish',
  'yarn npm publish',
  'yarn publish',
  ...PRODUCTION_CLIS.flatMap((cli) => cli.denyPrefixes),
];

/** Derives the deny rules for the baseline and for every entry point whose class is not `none`, sorted and unique. */
export function deriveDenyRules(
  entryPoints: readonly EntryPoint[],
  classes: ReadonlyMap<string, EntryPointClass>,
): string[] {
  const prefixes = [
    ...BASELINE_DENY_PREFIXES,
    ...entryPoints.filter((entry) => classes.get(entry.id) !== 'none').flatMap((entry) => entry.invocations),
  ];
  return [...new Set(prefixes.flatMap((prefix) => listRules(prefix)))].toSorted();
}

/**
 * Reads the agent's classification, `{ entryPoints: [{ id, class }] }`, and requires exactly one valid class for every
 * entry point in the inventory, so that none is left uncovered by omission.
 */
export function parseClassification(value: unknown, entryPoints: readonly EntryPoint[]): ClassificationOutcome {
  const entries = isRecord(value) ? value['entryPoints'] : undefined;
  if (!Array.isArray(entries)) {
    return { ok: false, error: 'invalid-classification', message: 'expected an object with an entryPoints array' };
  }
  const known = new Set(entryPoints.map((entry) => entry.id));
  const classes = new Map<string, EntryPointClass>();
  for (const entry of entries) {
    const id = isRecord(entry) ? entry['id'] : undefined;
    if (typeof id !== 'string' || !known.has(id)) {
      return invalid('an entry names an id that the inventory does not contain', { id });
    }
    const entryClass = isRecord(entry) ? entry['class'] : undefined;
    if (!isEntryPointClass(entryClass)) {
      return invalid(`entry "${id}" has a class outside ${ENTRY_POINT_CLASSES.join(', ')}`, { id, class: entryClass });
    }
    if (classes.has(id)) {
      return invalid(`entry "${id}" is classified twice`, { id });
    }
    classes.set(id, entryClass);
  }
  const missing = [...known].filter((id) => !classes.has(id));
  if (missing.length > 0) {
    return invalid('every entry point in the inventory needs a class', { missing });
  }
  return { ok: true, classes };
}

// region | Helpers

/** Builds an `invalid-classification` failure. */
function invalid(message: string, details: Record<string, unknown>): ClassificationOutcome {
  return { ok: false, error: 'invalid-classification', message, details };
}

/** Returns whether a value is one of the entry-point classes. */
function isEntryPointClass(value: unknown): value is EntryPointClass {
  return ENTRY_POINT_CLASSES.some((entryClass) => entryClass === value);
}

/**
 * Lists the rules that deny a command prefix with or without arguments. A trailing ` *` also matches the bare command
 * only when it is the rule's sole wildcard, so a prefix that contains `*` takes a second rule without it.
 */
function listRules(prefix: string): string[] {
  return prefix.includes('*') ? [`Bash(${prefix} *)`, `Bash(${prefix})`] : [`Bash(${prefix} *)`];
}

// endregion | Helpers

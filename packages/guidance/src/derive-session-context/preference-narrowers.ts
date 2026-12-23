/**
 * Narrows the values of a parsed preferences file to the types that the deriver consumes, throwing with the offending
 * key path when a value does not fit.
 */
import { isRecord } from '../lib/type-guards.ts';
import type { MergeApproval, PrInitialState } from './types.ts';

/**
 * Narrows `value` to one of `members`. Throws with the offending key path and the accepted values when it is none of
 * them.
 */
export function expectMember<Member extends string>(
  value: unknown,
  keyPath: string,
  members: readonly Member[],
): Member {
  const member = members.find((candidate) => candidate === value);
  if (member !== undefined) {
    return member;
  }
  throw new Error(`preferences: '${keyPath}' must be ${formatChoices(members)} (got ${formatValue(value)})`);
}

/**
 * Narrows `value` to the `merge.approval` enum. Throws with the offending key path when the value is neither `"ask"` nor
 * `"auto"`.
 */
export function expectMergeApproval(value: unknown): MergeApproval {
  if (value === 'ask' || value === 'auto') {
    return value;
  }
  throw new Error(`preferences: 'merge.approval' must be "ask" or "auto" (got ${formatValue(value)})`);
}

/** Narrows `value` to a non-empty string. Throws with the offending key path when the value is not one. */
export function expectNonEmptyString(value: unknown, keyPath: string): string {
  if (typeof value === 'string' && value !== '') {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be a non-empty string (got ${formatValue(value)})`);
}

/** Narrows `value` to a positive integer. Throws with the offending key path when the value is not one. */
export function expectPositiveInteger(value: unknown, keyPath: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be a positive integer (got ${formatValue(value)})`);
}

/**
 * Narrows `value` to the `pr.initial_state` enum. Throws with the offending key path when the value is neither `"draft"`
 * nor `"ready"`.
 */
export function expectPrInitialState(value: unknown): PrInitialState {
  if (value === 'draft' || value === 'ready') {
    return value;
  }
  throw new Error(`preferences: 'pr.initial_state' must be "draft" or "ready" (got ${formatValue(value)})`);
}

/** Narrows `value` to a plain object. Throws with the offending key path when the value is not one. */
export function expectRecord(value: unknown, keyPath: string): Record<string, unknown> {
  if (isRecord(value)) {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be an object (got ${formatValue(value)})`);
}

/**
 * Narrows `value` to the `scm` enum. Throws with the offending key path when the value is
 * neither `"github"` nor `"bitbucket"`.
 */
export function expectScm(value: unknown): 'github' | 'bitbucket' {
  if (value === 'github' || value === 'bitbucket') {
    return value;
  }
  throw new Error(`preferences: 'scm' must be "github" or "bitbucket" (got ${formatValue(value)})`);
}

/** Narrows `value` to `string`. Throws with the offending key path when the value is not a string. */
export function expectString(value: unknown, keyPath: string): string {
  if (typeof value === 'string') {
    return value;
  }
  throw new Error(`preferences: '${keyPath}' must be a string (got ${formatValue(value)})`);
}

/**
 * Renders an unknown value for an error message through `JSON.stringify`, falling back to `String` for a value that it
 * cannot serialize.
 */
export function formatValue(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// region | Helpers

/** Renders accepted values as a quoted list joined by commas and a final "or". */
function formatChoices(members: readonly string[]): string {
  const quoted = members.map((member) => JSON.stringify(member));
  return quoted.length <= 2 ? quoted.join(' or ') : `${quoted.slice(0, -1).join(', ')}, or ${quoted.at(-1)}`;
}

// endregion | Helpers

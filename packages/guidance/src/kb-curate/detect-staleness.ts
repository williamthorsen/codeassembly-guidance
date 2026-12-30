import type { Finding } from '@williamthorsen/kb';
import type { StoreLayout } from '@williamthorsen/kb/layout';

import { computeAgeDays } from '../kb-shared/note-helpers.ts';
import type { StoreAssertion } from '../kb-shared/read-store-assertions.ts';

/**
 * Reports verification-staleness findings for one assertion, both at `warning` severity:
 *
 * - `verification.unmarked`: The assertion doesn't have a verification date. Emitted only when
 *   `vaultUsesVerification` is true.
 * - `verification.stale`: The verification date is older than `staleAfterDays` whole days before `now`. Emitted
 *   regardless of `vaultUsesVerification`.
 *
 * Each message names the verification field of the store's `layout`.
 */
export function detectStaleness(input: {
  assertion: StoreAssertion;
  layout: StoreLayout;
  now: Date;
  staleAfterDays: number;
  vaultUsesVerification: boolean;
}): Finding[] {
  const { assertion, now, staleAfterDays, vaultUsesVerification } = input;
  const field = input.layout === 'memex' ? 'verified-at' : 'last-verified';
  const verifiedAt = assertion.verifiedAt ?? null;
  const ageDays = computeAgeDays(verifiedAt, now);

  if (ageDays === null) {
    if (!vaultUsesVerification) {
      return [];
    }
    return [
      {
        path: assertion.path,
        rule: 'verification.unmarked',
        severity: 'warning',
        message: `the note does not have a ${field} field; run kb-edit --verify after confirming the note still holds`,
      },
    ];
  }

  if (ageDays > staleAfterDays) {
    return [
      {
        path: assertion.path,
        rule: 'verification.stale',
        severity: 'warning',
        message: `${field} "${verifiedAt}" is ${ageDays} days old (threshold ${staleAfterDays}); re-verify with kb-edit --verify`,
      },
    ];
  }

  return [];
}

/** Reports whether a store has adopted verification stamps: true when at least one assertion has a usable one. */
export function vaultUsesVerification(assertions: readonly StoreAssertion[], now: Date): boolean {
  return assertions.some((assertion) => computeAgeDays(assertion.verifiedAt ?? null, now) !== null);
}

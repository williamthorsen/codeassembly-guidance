import type { Finding } from '@williamthorsen/kb';

import type { StoreAssertions } from '../kb-shared/read-store-assertions.ts';
import { detectStaleness, vaultUsesVerification } from './detect-staleness.ts';
import { detectSupersede } from './detect-supersede.ts';

/**
 * Produces the curate-only findings over a store's assertions as `kb`'s reader returns them: verification staleness
 * (threshold `staleAfterDays`), supersede-graph defects, and each assertion file that the reader could not map.
 * Whole-vault integrity and the shared lints belong to `@williamthorsen/kb/check`.
 */
export function detectCurateFindings(input: {
  storePath: string;
  store: StoreAssertions;
  now: Date;
  staleAfterDays: number;
}): Finding[] {
  const { storePath, store, now, staleAfterDays } = input;
  const usesVerification = vaultUsesVerification(store.assertions, now);

  return [
    ...store.assertions.flatMap((assertion) =>
      detectStaleness({
        assertion,
        layout: store.layout,
        now,
        staleAfterDays,
        vaultUsesVerification: usesVerification,
      }),
    ),
    ...detectSupersede({ storePath, store }),
    ...store.problems.map((problem): Finding => ({
      path: problem.path,
      rule: 'assertion.unreadable',
      severity: 'error',
      message: `the assertion could not be read: ${problem.errors.join('; ')}`,
    })),
  ];
}

/** Sorts findings by path, then line, then rule, for stable, readable output. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return findings.toSorted((a, b) => {
    if (a.path !== b.path) return a.path < b.path ? -1 : 1;
    const lineA = a.line ?? 0;
    const lineB = b.line ?? 0;
    if (lineA !== lineB) return lineA - lineB;
    if (a.rule === b.rule) return 0;
    return a.rule < b.rule ? -1 : 1;
  });
}

import { describe, expect, it } from 'vitest';

import type { StoreAssertion } from '../../kb-shared/read-store-assertions.ts';
import { detectStaleness, vaultUsesVerification } from '../detect-staleness.ts';

const NOW = new Date('2026-05-29T00:00:00Z');

describe(detectStaleness, () => {
  it('flags verification.unmarked when the verification date is absent and the vault uses verification', () => {
    const findings = detectStaleness({
      assertion: assertion(),
      layout: 'legacy',
      now: NOW,
      staleAfterDays: 90,
      vaultUsesVerification: true,
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe('verification.unmarked');
    expect(findings[0]?.severity).toBe('warning');
  });

  it('does not flag verification.unmarked when the vault does not use verification', () => {
    const findings = detectStaleness({
      assertion: assertion(),
      layout: 'legacy',
      now: NOW,
      staleAfterDays: 90,
      vaultUsesVerification: false,
    });

    expect(findings).toEqual([]);
  });

  it('flags verification.stale regardless of whether the vault uses verification', () => {
    const stale = assertion('2026-01-01');

    for (const vaultUsesVerification of [true, false]) {
      const findings = detectStaleness({
        assertion: stale,
        layout: 'legacy',
        now: NOW,
        staleAfterDays: 90,
        vaultUsesVerification,
      });

      expect(findings).toHaveLength(1);
      expect(findings[0]?.rule).toBe('verification.stale');
      expect(findings[0]?.severity).toBe('warning');
    }
  });

  it("doesn't produce any finding when the verification date is within the threshold", () => {
    const findings = detectStaleness({
      assertion: assertion('2026-05-20'),
      layout: 'legacy',
      now: NOW,
      staleAfterDays: 90,
      vaultUsesVerification: true,
    });

    expect(findings).toEqual([]);
  });

  it('honors a custom --stale-after threshold', () => {
    const recent = assertion('2026-05-20');
    const base = { assertion: recent, layout: 'legacy', now: NOW, vaultUsesVerification: true } as const;

    expect(detectStaleness({ ...base, staleAfterDays: 90 })).toEqual([]);
    expect(detectStaleness({ ...base, staleAfterDays: 5 })[0]?.rule).toBe('verification.stale');
  });

  it("names the verification field of the store's layout", () => {
    const stale = assertion('2026-01-01');
    const base = { assertion: stale, now: NOW, staleAfterDays: 90, vaultUsesVerification: true } as const;

    expect(detectStaleness({ ...base, layout: 'legacy' })[0]?.message).toMatch(/^last-verified /);
    expect(detectStaleness({ ...base, layout: 'memex' })[0]?.message).toMatch(/^verified-at /);
  });
});

describe(vaultUsesVerification, () => {
  it('returns false when every assertion lacks a verification date', () => {
    expect(vaultUsesVerification([assertion(), assertion()], NOW)).toBe(false);
  });

  it('returns true when at least one assertion has a verification date', () => {
    expect(vaultUsesVerification([assertion(), assertion('2026-05-20')], NOW)).toBe(true);
  });
});

// region | Helpers

/** Builds an assertion verified on `verifiedAt`, or unverified when it is omitted. */
function assertion(verifiedAt?: string): StoreAssertion {
  return {
    recordType: 'assertion',
    path: '/store/content/assertions/Note.md',
    relativePath: 'content/assertions/Note.md',
    title: 'Note',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...(verifiedAt !== undefined && { verifiedAt }),
    tags: ['x'],
    addressedBy: [],
    extra: {},
    body: 'Body.\n',
  };
}

// endregion | Helpers

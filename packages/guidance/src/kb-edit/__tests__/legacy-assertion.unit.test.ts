import type { KbAssertion } from '@williamthorsen/kb/records';
import { describe, expect, it } from 'vitest';

import { applyLegacyChanges, toStoredAssertion } from '../legacy-assertion.ts';

const LEGACY: KbAssertion = {
  recordType: 'assertion',
  title: 'Old',
  created: '2026-05-01T08:17:23Z',
  updated: '2026-05-01T08:17:23Z',
  lastVerified: '2026-05-02T00:00:00Z',
  tags: ['x', 'deprecated'],
  addressedBy: ['#1'],
  supersedes: 'content/assertions/Older.md',
  supersededBy: 'content/assertions/New.md',
  extra: { type: 'howto' },
  body: '\nOld body.\n',
};

describe(toStoredAssertion, () => {
  it('renames the legacy fields, keeps superseded-by in extra, and drops the body separator', () => {
    expect(toStoredAssertion(LEGACY, 'content/assertions/Old.md')).toEqual({
      recordType: 'assertion',
      path: 'content/assertions/Old.md',
      title: 'Old',
      createdAt: '2026-05-01T08:17:23Z',
      updatedAt: '2026-05-01T08:17:23Z',
      verifiedAt: '2026-05-02T00:00:00Z',
      tags: ['x', 'deprecated'],
      addressedBy: ['#1'],
      supersedes: 'content/assertions/Older.md',
      extra: { type: 'howto', 'superseded-by': 'content/assertions/New.md' },
      body: 'Old body.\n',
    });
  });
});

describe(applyLegacyChanges, () => {
  it('writes each change to its legacy field', () => {
    const next = applyLegacyChanges(LEGACY, {
      updatedAt: '2026-05-24T14:35:00Z',
      verifiedAt: '2026-05-24T14:35:00Z',
      tags: ['y'],
      addressedBy: ['#2'],
    });

    expect(next).toMatchObject({
      updated: '2026-05-24T14:35:00Z',
      lastVerified: '2026-05-24T14:35:00Z',
      tags: ['y'],
      addressedBy: ['#2'],
      body: '\nOld body.\n',
    });
  });

  it('restores the body separator only on a body that had one', () => {
    expect(applyLegacyChanges(LEGACY, { body: 'New body.\n' }).body).toBe('\nNew body.\n');
    expect(applyLegacyChanges({ ...LEGACY, body: '' }, { body: '\n\nNew.\n' }).body).toBe('\n\nNew.\n');
  });
});

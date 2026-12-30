import type { KbStoredAssertion } from '@williamthorsen/kb/store';

/** Builds a baseline stored assertion for an operation under test, with overrides merged in. */
export function buildStoredAssertion(overrides: Partial<KbStoredAssertion> = {}): KbStoredAssertion {
  return {
    recordType: 'assertion',
    path: 'records/assertions/example--01HZC0000000000000000000AA.md',
    title: 'Example',
    createdAt: '2026-05-01T08:17:23Z',
    updatedAt: '2026-05-01T08:17:23Z',
    tags: ['example'],
    addressedBy: [],
    extra: {},
    body: 'body',
    ...overrides,
  };
}
